import { randomUUID } from "node:crypto";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";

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
  await context.addInitScript(({ answer, now }) => {
    let state = sessionStorage.getItem("test.permission") ?? now;
    Object.defineProperty(Notification, "permission", { get: () => state });
    Notification.requestPermission = async () => {
      sessionStorage.setItem("test.permission", answer);
      return (state = answer) as NotificationPermission;
    };
    const make = (options: PushSubscriptionOptionsInit) => ({
      options, toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/test", keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) } }),
      endpoint: "https://fcm.googleapis.com/fcm/send/test",
      unsubscribe: async () => {
        localStorage.setItem("test.unsubscribed", "1");
        localStorage.removeItem("test.key");
        return true;
      },
    });
    PushManager.prototype.subscribe = async (options) => {
      localStorage.setItem("test.key", JSON.stringify([...(options!.applicationServerKey as Uint8Array)]));
      return make(options!) as unknown as PushSubscription;
    };
    PushManager.prototype.getSubscription = async () => {
      const key = localStorage.getItem("test.key");
      return key ? (make({ applicationServerKey: new Uint8Array(JSON.parse(key)).buffer }) as unknown as PushSubscription) : null;
    };
  }, { answer, now });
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
  expect(manifest).not.toHaveProperty("description");
  for (const path of [...manifest.icons.map(({ src }: { src: string }) => src), "/icons/apple-touch-icon.png", "/icons/badge-96.png"]) {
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
  await expect(page.getByText(/^You refused notifications\./)).toBeVisible();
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
  await expect(page.getByText("Hi Asha")).toBeVisible();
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
    await page.getByRole("button", { name: /Start fresh/ }).click();
    await expect(page).toHaveURL(/\/app\/onboarding$/);
    await expect.poll(() => seen.slice(3)).toEqual(["POST /session", "POST /devices"]);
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
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Who is training today?");

    await context.addInitScript(() => void Object.defineProperty(navigator, "standalone", { value: true }));
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Who is training today?");
  });
});

test("the push test page rings three times and keeps its result", async ({ page, context }) => {
  await signIn(context, "sample_beginner", { calls: true });
  await fakePush(context, "granted");
  await page.route("**/api/v1/calls", (route) => route.fulfill({ status: 202, json: { call: {} } }));
  await page.route("**/api/v1/devices", async (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { devices: [{ platform: "ios", lastStatus: 201, failures: 0 }] } })
      : route.fulfill({ json: { id: "1" } }));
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
