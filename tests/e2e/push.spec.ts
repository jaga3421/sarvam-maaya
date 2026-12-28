import { randomUUID } from "node:crypto";
import { type BrowserContext, expect, type Page, SESSION, SUPABASE, test } from "./test";

// No push service takes part: the browser's own subscription is replaced by a made-up one, and a test that saves it
// on the server never lets the server ring. So nothing leaves this machine.
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";
const origin = () => test.info().project.use.baseURL!;

test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

async function invite({ request }: BrowserContext) {
  expect((await request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: { origin: origin() } })).status()).toBe(204);
}
async function signIn(context: BrowserContext, persona: string, { calls = false } = {}) {
  await invite(context);
  const headers = { origin: origin() };
  await context.request.post("/api/v1/session", { data: { persona }, headers });
  if (calls) await context.request.post("/api/v1/consents", { data: { kind: "calls", granted: true }, headers });
}

/** Lets the page answer the question about notifications, and hand out a made-up subscription. */
async function fakePush(context: BrowserContext, answer: NotificationPermission, now: NotificationPermission = "default") {
  await context.addInitScript(({ answer, now, test }) => {
    let state = sessionStorage.getItem("test.permission") ?? now;
    Object.defineProperty(Notification, "permission", { get: () => state });
    Notification.requestPermission = async () => {
      sessionStorage.setItem("test.permission", answer);
      return (state = answer) as NotificationPermission;
    };
    // Every new subscription gets another address, like a real one. Tabs share it. No other test has it: with Supabase two
    // of them run on one database at the same time, and an address belongs to one person.
    const address = () => `https://fcm.googleapis.com/fcm/send/test-${test}-${localStorage.getItem("test.count")}`;
    const make = (options: PushSubscriptionOptionsInit) => {
      const endpoint = address();
      return {
        options, endpoint, toJSON: () => ({ endpoint, keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) } }),
        unsubscribe: async () => {
          localStorage.setItem("test.unsubscribed", `${localStorage.getItem("test.unsubscribed") ?? ""}${endpoint} `);
          localStorage.removeItem("test.key");
          return true;
        },
      };
    };
    PushManager.prototype.subscribe = async (options) => {
      localStorage.setItem("test.count", String(Number(localStorage.getItem("test.count")) + 1));
      localStorage.setItem("test.key", JSON.stringify([...(options!.applicationServerKey as Uint8Array)]));
      return make(options!) as unknown as PushSubscription;
    };
    PushManager.prototype.getSubscription = async () => {
      const key = localStorage.getItem("test.key");
      return key ? (make({ applicationServerKey: new Uint8Array(JSON.parse(key)).buffer }) as unknown as PushSubscription) : null;
    };
  }, { answer, now, test: randomUUID() });
}

/** The requests to our own API that change something, in order. */
function changes(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/v1/") && request.method() !== "GET") seen.push(`${request.method()} ${path.slice(7)}`);
  });
  return seen;
}
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${process.env.SHOTS}/push-${name}-${page.viewportSize()!.width}.png`, fullPage: true });
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("the app can be installed", async ({ page, context, request }) => {
  await signIn(context, "sample_beginner");
  await page.goto("/app/home");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/app.webmanifest");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/icons/apple-touch-icon.png");
  expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.scriptURL)).toBe(`${origin()}/sw.js`);
  const manifest = await (await request.get("/app.webmanifest")).json();
  expect(manifest).toMatchObject({ id: "/app/home", start_url: "/app/home", scope: "/", display: "standalone" });
  // Anyone can read this file, so it names what everybody may know.
  expect(JSON.stringify(manifest)).not.toMatch(/call|voice|camera|sarvam/i);
  for (const path of [...[...manifest.icons, ...manifest.screenshots].map(({ src }: { src: string }) => src), "/icons/apple-touch-icon.png", "/icons/badge-96.png"]) {
    expect((await request.get(path)).headers()["content-type"]).toBe("image/png");
  }
  const worker = await request.get("/sw.js");
  expect(worker.headers()["cache-control"]).toContain("no-cache");
  expect(await worker.text()).not.toMatch(/coach|voice|sarvam|workout/i);
});

test("a yes to calls also turns on notifications, and then the phone may be locked", async ({ page, context }) => {
  await signIn(context, "sample_beginner");
  await fakePush(context, "granted");
  await page.goto("/app/home");
  await page.getByRole("button", { name: "Let the coach call you" }).click();
  const seen = changes(page);
  await page.getByRole("dialog").getByRole("button", { name: /^Yes/ }).click();
  await expect(page.getByRole("button", { name: "Call coach now" })).toBeVisible();
  expect(seen.sort()).toEqual(["POST /consents", "POST /devices"]);
  await expect(page.getByText("The coach can only ring while the app is open.")).toBeHidden();
  await shot(page, "ready");
  await page.getByRole("button", { name: "Ring me later" }).click();
  await shot(page, "later");
  // The answer is made up, so that no real push is sent.
  await page.route("**/api/v1/calls", (route) => route.fulfill({ status: 202, json: { call: {} } }));
  await page.getByRole("button", { name: "In 2 minutes" }).click();
  await expect(page.getByText("Ringing in 2 minutes. You can lock your phone.")).toBeVisible();
  await shot(page, "countdown");
  expect(await fits(page)).toBe(true);
});

test("after a refusal the coach rings in the open app only, and home says so", async ({ page, context }) => {
  await signIn(context, "sample_beginner");
  await fakePush(context, "denied");
  await page.goto("/app/home");
  await page.getByRole("button", { name: "Let the coach call you" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Yes/ }).click();
  await expect(page.getByText("Notifications are off, so the coach can only ring while the app is open.")).toBeAttached();
  await expect(page.getByText("The coach can only ring while the app is open.", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Notifications are blocked\./)).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn on notifications" })).toHaveCount(0);
  await shot(page, "refused");
  await page.getByRole("button", { name: "Call coach now" }).click();
  await expect(page.getByText("Coach is calling")).toBeVisible();
  await expect(page.getByRole("button", { name: "Call coach now" })).toBeDisabled();
  await shot(page, "ringing");
});

for (const way of ["Go on without notifications", "Close"]) {
  test(`someone who never answers the browser can go on with "${way}"`, async ({ page, context }) => {
    await signIn(context, "sample_beginner");
    await fakePush(context, "granted");
    await context.addInitScript(() => void (Notification.requestPermission = () => new Promise(() => {})));
    await page.goto("/app/home");
    await page.getByRole("button", { name: "Let the coach call you" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^Yes/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Go on without notifications" })).toBeVisible();
    await dialog.getByRole("button", { name: way }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("button", { name: "Turn on notifications" })).toBeVisible();
  });
}

test("a tapped notification moves the open app to the call", async ({ page, context }) => {
  await signIn(context, "sample_beginner");
  await page.goto("/app/home");
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  const say = (path: string) => page.evaluate((path) => {
    navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "open", path } }));
  }, path);
  await say("https://example.com/");
  await say("/");
  await expect(page).toHaveURL(/\/app\/home$/);
  await say("/app/live?call=1");
  await expect(page).toHaveURL(/\/app\/live\?call=1$/);
});

for (const [name, isLost] of [["", false], [", also when the server cannot be told", true]] as const) {
  test(`leaving takes this device from the person first${name}`, async ({ page, context }) => {
    await signIn(context, "fresh_start");
    await fakePush(context, "granted", "granted");
    await context.addInitScript(() => {
      // As if this person had turned notifications on.
      if (!localStorage.getItem("test.unsubscribed")) localStorage.setItem("test.key", "[1]");
    });
    const seen = changes(page);
    await page.goto("/app/onboarding");
    await expect.poll(() => seen).toEqual(["POST /devices"]);
    if (isLost) await page.route("**/api/v1/devices", (route) => route.abort());
    await page.getByRole("button", { name: "Choose another person" }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(seen).toEqual(["POST /devices", "DELETE /devices", "DELETE /session"]);
    if (isLost) {
      expect(await page.evaluate(() => localStorage.getItem("test.key"))).toBeNull();
      return;
    }
    await page.getByRole("button", { name: "Set it up yourself" }).click();
    await expect(page).toHaveURL(/\/app\/onboarding$/);
    await expect.poll(() => seen.slice(3)).toEqual([
      // With Supabase the first one is refused, and the browser signs in there.
      ...(SUPABASE ? ["POST /session"] : []), "POST /session", "POST /devices",
    ]);
  });
}

test.describe("on an iPhone", () => {
  test.use({ userAgent: IPHONE });
  test("the browser first shows how to install, and the installed app does not", async ({ page, context }) => {
    await page.goto("/login");
    await expect(page.locator("body")).not.toContainText("Home Screen");
    await invite(context);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Put Maaya on your Home Screen");
    await expect(page.getByRole("listitem")).toHaveCount(3);
    expect(await fits(page)).toBe(true);
    await shot(page, "install");
    await page.getByRole("button", { name: "Continue in the browser" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Who do you want to be?");

    await context.addInitScript(() => void Object.defineProperty(navigator, "standalone", { value: true }));
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Who do you want to be?");
  });
});

test("the push test page rings three times and keeps its result", async ({ page, context }) => {
  await signIn(context, "sample_beginner", { calls: true });
  await fakePush(context, "granted");
  await page.route("**/api/v1/calls", (route) => route.fulfill({ status: 202, json: { call: {} } }));
  await page.route("**/api/v1/devices", async (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { devices: [{ platform: "ios", lastStatus: 201, failures: 0 }], owner: "o" } })
      : route.fulfill({ json: { id: "1", owner: "o" } }));
  await page.clock.install();
  await page.goto("/app/lab");
  await page.getByRole("link", { name: /T5a/ }).click();
  await expect(page.getByRole("button", { name: /^Ring in 20 seconds/ })).toBeDisabled();
  await page.getByRole("button", { name: "Turn on notifications here" }).click();
  await expect(page.getByText("This device can ring now.")).toBeVisible();
  for (let round = 1; round <= 3; round++) {
    await page.getByRole("button", { name: `Ring in 20 seconds (${round} / 3)` }).click();
    await expect(page.getByText(/^Lock the phone now/)).toBeVisible();
    if (round === 2) await page.reload();   // as after a tap on the notification
    await page.clock.runFor(32_000);
    await expect(page.locator("pre")).toContainText(`Ring ${round}, push service status: ios 201`);
  }
  await page.getByLabel("Yes").check();
  await expect(page.locator("pre")).toContainText("Tap opened the call: Yes");
  await expect(page.locator("pre")).not.toContainText("http");
  await shot(page, "lab");
  await page.getByRole("button", { name: "Start again" }).click();
  await expect(page.locator("pre")).toHaveCount(0);
});

test("the push test page is closed to a visitor without the code", async ({ request }) => {
  expect((await request.get("/app/lab/push")).status()).toBe(404);
});

/** The push addresses that a page saves on the server. */
function addresses(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/v1/devices")) seen.push(request.postDataJSON().endpoint);
  });
  return seen;
}
const givenUp = (page: Page) => page.evaluate(() => (localStorage.getItem("test.unsubscribed") ?? "").trim().split(" ").filter(Boolean));
const choose = (page: Page, name: RegExp) => page.getByRole("button", { name }).first().click();
/** Asha signs in, wants calls, and this browser rings for her account. Returns its address. */
async function ashaRegisters(page: Page): Promise<string> {
  const saved = addresses(page);
  await page.goto("/login");
  await choose(page, /Asha/);
  await page.getByRole("button", { name: "Let the coach call you" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Yes/ }).click();
  await expect(page.getByRole("button", { name: "Call coach now" })).toBeVisible();
  await expect.poll(() => saved.length).toBeGreaterThan(0);
  await expect.poll(async () => (await (await page.context().request.get("/api/v1/home")).json()).pushReady).toBe(true);
  expect(new Set(saved).size).toBe(1);
  // The same person keeps the address.
  await page.reload();
  await expect.poll(() => saved.length).toBeGreaterThan(1);
  expect(new Set(saved).size).toBe(1);
  expect(await givenUp(page)).toEqual([]);
  return saved[0]!;
}

test("choosing another person in a second tab gives up the address of the first", async ({ page, context }) => {
  await invite(context);
  await fakePush(context, "granted", "granted");
  const second = await context.newPage();
  await second.goto("/login");
  const ashas = await ashaRegisters(page);
  const ravis = addresses(second);
  // With Supabase a session stays with its first person, so that one leaves first, as "Switch person" does it.
  if (SUPABASE) await context.clearCookies({ name: SESSION });
  await choose(second, /Ravi/);
  await expect(second.getByText("Welcome Ravi")).toBeVisible();
  await expect.poll(() => ravis.length).toBeGreaterThan(0);
  expect(ravis).not.toContain(ashas);
  expect(await givenUp(second)).toEqual([ashas]);
});

test("so does choosing another person after the session ended, also when the server first fails", async ({ page, context }) => {
  await invite(context);
  await fakePush(context, "granted", "granted");
  const ashas = await ashaRegisters(page);
  await context.clearCookies({ name: SESSION });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page).toHaveURL(/\/login$/);
  const ravis = addresses(page);
  await page.route("**/api/v1/devices", (route) => route.fulfill({ status: 500, body: "" }), { times: 1 });
  await choose(page, /Ravi/);
  await expect(page.getByText("Welcome Ravi")).toBeVisible();
  await expect.poll(() => ravis.length, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(ravis).not.toContain(ashas);
  expect(await givenUp(page)).toEqual([ashas]);
});

test("the mark in the browser says nothing about the person", async ({ page, context }) => {
  await invite(context);
  await fakePush(context, "granted", "granted");
  await ashaRegisters(page);
  expect(await page.evaluate(() => localStorage.getItem("maaya.push.owner"))).toMatch(/^[\w-]{43}$/);
});

test("an open home shows a ring within seconds, without notifications", async ({ page, context }) => {
  await signIn(context, "sample_beginner", { calls: true });
  await fakePush(context, "denied", "denied");
  await page.goto("/app/home");
  await expect(page.getByRole("button", { name: "Call coach now" })).toBeVisible();
  // From elsewhere, so that no countdown on this page looks for it.
  await context.request.post("/api/v1/calls", { data: { kind: "pre_workout", delaySeconds: 0 }, headers: { origin: origin() } });
  await expect(page.getByText("Coach is calling")).toBeVisible({ timeout: 8_000 });
});

test("home looks for a ring only while it is seen, and only with consent", async ({ page, context }) => {
  await signIn(context, "sample_beginner");
  await fakePush(context, "denied", "denied");
  let looks = 0;
  page.on("request", (request) => void (request.url().endsWith("/calls/active") && looks++));
  await page.clock.install();
  await page.goto("/app/home");
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await page.clock.runFor(20_000);
  expect(looks).toBe(0);
  await context.request.post("/api/v1/consents", { data: { kind: "calls", granted: true }, headers: { origin: origin() } });
  await page.reload();
  await expect(page.getByRole("button", { name: "Call coach now" })).toBeVisible();
  await page.clock.runFor(4_500);
  await expect.poll(() => looks).toBe(1);
  await page.evaluate(() => Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }));
  await page.clock.runFor(20_000);
  expect(looks).toBe(1);
});

test("a missed call has a line on home", async ({ page, context }) => {
  await signIn(context, "sample_beginner", { calls: true });
  await fakePush(context, "denied", "denied");
  await page.route("**/api/v1/home", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), missedCall: "today at 7:05 PM" } });
  });
  await page.goto("/app/home");
  await expect(page.getByText("The coach called you today at 7:05 PM.")).toBeVisible();
  await shot(page, "missed");
});

test("the countdown ends when its call is called off", async ({ page, context }) => {
  await signIn(context, "sample_beginner", { calls: true });
  await fakePush(context, "denied", "denied");
  await page.goto("/app/home");
  await page.getByRole("button", { name: "Ring me later" }).click();
  await page.getByRole("button", { name: "In 1 minute" }).click();
  await expect(page.getByText(/^Ringing in 1 minute/)).toBeVisible();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Skip it" }).click();
  await expect(page.getByText("Your plan changed, so the coach will not ring now.")).toBeVisible({ timeout: 8_000 });
  await expect(page.getByText(/^Ringing in/)).toBeHidden();
  await expect(page.getByRole("button", { name: "Call coach now" })).toBeEnabled();
});

test("the keyboard stays at the calls after a yes and after choosing a delay", async ({ page, context }) => {
  await signIn(context, "sample_beginner");
  await fakePush(context, "denied", "denied");
  await page.goto("/app/home");
  const focused = () => page.evaluate(() => document.activeElement!.textContent);
  await page.getByRole("button", { name: "Let the coach call you" }).press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: /^Yes/ }).press("Enter");
  await expect(page.getByRole("button", { name: "Call coach now" })).toBeVisible();
  await expect.poll(focused).toMatch(/^Call coach now/);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Call coach now" })).toBeFocused();
  await page.getByRole("button", { name: "Ring me later" }).press("Enter");
  await page.getByRole("button", { name: "In 2 minutes" }).press("Enter");
  await expect(page.getByText(/^Ringing in 2 minutes/)).toBeVisible();
  await expect.poll(focused).toMatch(/^Ringing in 2 minutes/);
});

test("the push test page says when nobody is signed in", async ({ page, context }) => {
  await invite(context);
  await page.goto("/app/lab/push");
  await expect(page.getByText(/^Nobody is signed in/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn on notifications here" })).toHaveCount(0);
});
