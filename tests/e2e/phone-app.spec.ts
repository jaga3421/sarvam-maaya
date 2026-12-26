import { randomUUID } from "node:crypto";
import type { CallCard, HomeView } from "@/contracts/calls";
import { type BrowserContext, expect, type Page, test } from "./test";

// The pages inside our Android app. The phone is made up here: it answers like PhonePlugin.java and keeps what it was asked.
test.describe.configure({ timeout: 90_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

const headers = () => ({ origin: test.info().project.use.baseURL! });
async function signIn({ request }: BrowserContext) {
  for (const [path, data] of [["/invite", { code: "test-invite" }], ["/session", { persona: "sample_beginner" }], ["/consents", { kind: "calls", granted: true }]] as const) {
    expect((await request.post(`/api/v1${path}`, { data, headers: headers() })).ok(), path).toBe(true);
  }
}
async function ring({ request }: BrowserContext): Promise<string> {
  const { call } = (await (await request.post("/api/v1/calls", { data: { kind: "pre_workout", delaySeconds: 0 }, headers: headers() })).json()) as { call: CallCard };
  await expect.poll(async () => ((await (await request.get("/api/v1/home")).json()) as HomeView).activeCall?.state).toBe("ringing");
  return call.id;
}

type State = { canRing: boolean; notifications: string; microphone: string; fullScreen: boolean };
const DEVICE = "a".repeat(30);
const ALL: State = { canRing: true, notifications: "granted", microphone: "granted", fullScreen: true };
const fakePhone = (context: BrowserContext, state: State, isAnswered = false) => context.addInitScript(({ state, isAnswered, device }) => {
  const asked: [string, object][] = [];
  Object.assign(window, {
    asked, phone: state,
    Capacitor: {
      getPlatform: () => "android",
      nativePromise: async (_plugin: string, method: string, options: { call?: string }) => {
        asked.push([method, options]);
        if (method === "allow") Object.assign(state, { notifications: "granted", microphone: "granted" });
        if (method === "state" || method === "allow") return { ...state };
        if (method === "token") return { token: device };
        // Only once, like the phone.
        if (method === "showsCall") return { isAnswered: isAnswered && asked.filter(([name]) => name === "showsCall").length === 1 };
        return {};
      },
    },
  });
}, { state, isAnswered, device: DEVICE });
const asked = (page: Page) => page.evaluate(() => (window as unknown as { asked: [string, object][] }).asked);
const methods = async (page: Page) => (await asked(page)).map(([method]) => method);

/** The settings for Firebase are not there in a test, so the server's answers about devices are made up. */
async function fakeDevices(page: Page, canRingApp: boolean) {
  const saved: unknown[] = [];
  await page.route("**/api/v1/devices", (route) => {
    const method = route.request().method();
    if (method === "POST") saved.push(route.request().postDataJSON());
    if (method === "DELETE") saved.push("removed");
    return route.fulfill({ json: { devices: [], owner: "o".repeat(43), canRingApp, pushReady: true } });
  });
  return saved;
}

test("one tap allows notifications and the microphone, and saves the address of the app", async ({ page, context }) => {
  await signIn(context);
  await fakePhone(context, { ...ALL, notifications: "default", microphone: "default" });
  const saved = await fakeDevices(page, true);
  await page.goto("/app/home");
  await page.getByRole("button", { name: "Turn on notifications" }).click();
  await expect.poll(() => saved).toEqual([{ endpoint: `fcm:${DEVICE}`, platform: "android" }]);
  expect(await methods(page)).toEqual(expect.arrayContaining(["state", "allow", "token"]));
  // The app needs neither our worker nor a way to be installed.
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  await expect(page.getByRole("region", { name: "Install Maaya" })).toBeHidden();
});

/** The person changes something in the settings of the phone, and comes back. */
const comeBack = (page: Page, change: Partial<State>) => page.evaluate((change) => {
  Object.assign((window as unknown as { phone: object }).phone, change);
  document.dispatchEvent(new Event("visibilitychange"));
}, change);

test("turned off in the phone's settings the address leaves the server, and it comes back with them", async ({ page, context }) => {
  await signIn(context);
  await fakePhone(context, { ...ALL });
  const saved = await fakeDevices(page, true);
  await page.goto("/app/home");
  await expect.poll(() => saved.length).toBeGreaterThan(0);
  await comeBack(page, { notifications: "denied" });
  await expect.poll(() => saved.at(-1)).toBe("removed");
  await comeBack(page, { notifications: "granted" });
  await expect.poll(() => saved.at(-1)).toEqual({ endpoint: `fcm:${DEVICE}`, platform: "android" });
});

test("without the settings of the server the app says that it rings only while it is open", async ({ page, context }) => {
  await signIn(context);
  await fakePhone(context, { ...ALL, notifications: "default" });
  const saved = await fakeDevices(page, false);
  await page.goto("/app/home");
  await page.getByRole("button", { name: "Turn on notifications" }).click();
  await expect(page.getByRole("button", { name: "Turn on notifications" })).toBeHidden();
  await expect(page.getByText("The coach can only ring while the app is open.")).toBeVisible();
  expect(saved).toEqual([]);
});

for (const [what, state, button] of [
  ["fullScreen", { ...ALL, fullScreen: false }, "Allow full-screen calls"],
  ["microphone", { ...ALL, microphone: "denied" }, "Allow it in the phone’s settings"],
  ["notifications", { ...ALL, notifications: "denied" }, "Allow them in the phone’s settings"],
] as const) {
  test(`settings have one clear step for ${what}, and it goes away when that is done`, async ({ page, context }) => {
    await signIn(context);
    await fakePhone(context, { ...state });
    await fakeDevices(page, true);
    await page.goto("/app/settings");
    await page.getByRole("button", { name: button }).click();
    expect(await asked(page)).toContainEqual(["openSettings", { what }]);
    await comeBack(page, ALL);
    await expect(page.getByRole("button", { name: button })).toBeHidden();
  });
}

test("an answer on the phone's own screen starts the call without a second tap", async ({ page, context }) => {
  await signIn(context);
  await fakePhone(context, { ...ALL }, true);
  const id = await ring(context);
  await page.goto(`/app/live?call=${id}`);
  await expect(page.getByRole("log")).toBeVisible();
  expect(await asked(page)).toContainEqual(["showsCall", { call: id }]);
  expect(await methods(page)).toContain("callOn");
  expect(await methods(page)).not.toContain("hasNoCall");

  // The button in the notification of the phone.
  await page.evaluate(() => window.dispatchEvent(new Event("phone:hangup")));
  await expect(page.getByRole("log")).toBeHidden();
  await expect.poll(() => methods(page)).toContain("callOff");
});

test("a ring that nobody answered on the phone waits for a tap here", async ({ page, context }) => {
  await signIn(context);
  await fakePhone(context, { ...ALL });
  await page.goto(`/app/live?call=${await ring(context)}`);
  await expect(page.getByRole("button", { name: "Answer", exact: true })).toBeVisible();
  expect(await methods(page)).not.toContain("callOn");
});

test("an answer that comes too late sends the phone back behind its lock", async ({ page, context }) => {
  await signIn(context);
  await fakePhone(context, { ...ALL }, true);
  const id = await ring(context);
  // Taken on another device while this phone still rang.
  expect((await context.request.post(`/api/v1/calls/${id}/answer`, { data: { mic: "not_asked" }, headers: headers() })).ok()).toBe(true);
  await page.goto(`/app/live?call=${id}`);
  await expect.poll(() => asked(page)).toContainEqual(["hasNoCall", { call: id }]);
  expect(await methods(page)).not.toContain("callOn");
});

test("so does a page that cannot load the call", async ({ page, context }) => {
  await signIn(context);
  await fakePhone(context, { ...ALL }, true);
  const id = await ring(context);
  await page.route("**/api/v1/live**", (route) => route.fulfill({ status: 500, json: { error: { code: "INTERNAL", message: "Broken.", retryable: true } } }));
  await page.goto(`/app/live?call=${id}`);
  await expect.poll(() => asked(page)).toContainEqual(["hasNoCall", { call: id }]);
});

const aboutTheEnd = async (page: Page) =>
  (await asked(page)).filter(([method]) => ["callOff", "showsAdvice"].includes(method));

for (const [kind, isUrgent, title, close] of [["urgent", "Yes", "Get help now", "Close"], ["mild", "No", "Take care of it", "Stop for today"]] as const) {
  test(`${kind} advice stays above the lock when the call ends, until it is closed`, async ({ page, context }) => {
    await signIn(context);
    await fakePhone(context, { ...ALL }, true);
    await page.goto(`/app/live?call=${await ring(context)}`);
    await expect(page.getByRole("log")).toBeVisible();
    await page.getByRole("button", { name: "Something hurts", exact: true }).click();
    const sheet = page.getByRole("dialog");
    if (kind === "mild") await sheet.getByRole("radio", { name: "Knee" }).check();
    await sheet.getByRole("radio", { name: isUrgent, exact: true }).check();
    await sheet.getByRole("button", { name: "Continue" }).click();
    const heading = page.getByRole("heading", { level: 1, name: title });
    await expect(heading).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("phone:hangup")));
    // The end of the call lets go of the microphone. The advice does not close with it.
    await expect.poll(() => aboutTheEnd(page)).toEqual([["showsAdvice", { isOn: true }], ["callOff", {}]]);
    await expect(heading).toBeVisible();

    // The phone covers the page before anything else of it shows.
    await page.evaluate(() => {
      const { Capacitor } = window as unknown as { Capacitor: { nativePromise: (...all: unknown[]) => Promise<unknown> } };
      const ask = Capacitor.nativePromise;
      Capacitor.nativePromise = async (...all) => {
        if (all[1] === "showsAdvice") Object.assign(window, { shownThen: (window as { shownThen?: string }).shownThen ?? document.querySelector("h1")?.textContent });
        return ask(...all);
      };
    });
    await page.getByRole("button", { name: close, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Call ended" })).toBeVisible();
    expect((await aboutTheEnd(page))[2]).toEqual(["showsAdvice", { isOn: false }]);
    expect(await page.evaluate(() => (window as { shownThen?: string }).shownThen)).toBe(title);
  });
}

const INSTAGRAM = "Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36 Instagram 350.0";
test("inside another app, home shows the way to Chrome and can be told not now", async ({ browser }) => {
  const context = await browser.newContext({ ...test.info().project.use, userAgent: INSTAGRAM, extraHTTPHeaders: { "x-real-ip": randomUUID() } });
  await signIn(context);
  const page = await context.newPage();
  await page.goto("/app/home");
  const note = page.getByRole("region", { name: "Install Maaya" });
  const link = await note.getByRole("link", { name: "Open in Chrome" }).getAttribute("href");
  expect(link).toBe(`intent://${new URL(headers().origin).host}/app/home#Intent;scheme=https;package=com.android.chrome;end`);
  await note.getByRole("button", { name: "Not now" }).click();
  await expect(note).toBeHidden();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(note).toBeHidden();
  // Settings still have it.
  await page.goto("/app/settings");
  await expect(note).toBeVisible();
  await context.close();
});
