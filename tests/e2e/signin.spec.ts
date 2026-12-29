import { randomUUID } from "node:crypto";
import type { HomeView } from "@/contracts/calls";
import { expectReachable, expectSheetFits, largeText, SMALL } from "./layout";
import { type BrowserContext, expect, type Page, SUPABASE, test } from "./test";

// The sign-in with Supabase, as people do it: `pnpm test:db pnpm test:e2e signin.spec`.
test.skip(!SUPABASE, "needs the stand-in for Supabase");
test.beforeEach(({ context }) => invite(context));

const origin = () => test.info().project.use.baseURL!;
async function invite(context: BrowserContext): Promise<void> {
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  await context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: { origin: origin() } });
}
const card = (page: Page, name: RegExp) => page.getByRole("listitem").getByRole("button", { name });
const PASSWORD = "test-first-password";
const newEmail = () => `${randomUUID()}@example.com`;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const password = (page: Page) => page.getByLabel("Password", { exact: true });
/** The other button of the form switches between the two. */
async function choose(page: Page, mode: "Log in" | "Sign up"): Promise<void> {
  if ((await page.getByRole("form", { name: mode }).count()) > 0) return;
  await button(page, mode === "Log in" ? "Log in instead" : "Sign up").click();
  await expect(page.getByRole("form", { name: mode })).toBeVisible();
}
/** Fills in the form and sends it. */
async function send(page: Page, mode: "Log in" | "Sign up", email: string, secret = PASSWORD): Promise<void> {
  await choose(page, mode);
  await page.getByLabel("Email").fill(email);
  await password(page).fill(secret);
  await button(page, mode).click();
}
async function signUp(page: Page, email = newEmail()): Promise<string> {
  await page.goto("/login");
  await send(page, "Sign up", email);
  await page.waitForURL("**/app/onboarding");
  return email;
}
/** Answers all questions through the API, for tests of what comes after them. */
async function setUp(page: Page): Promise<void> {
  const reply = await page.request.put("/api/v1/profile", { headers: { origin: origin() }, data: {
    displayName: "Tara", timeZone: "Asia/Kolkata", language: { code: "en", mix: false }, experience: "new", equipment: ["mat"], workoutTime: "19:00", callTime: "08:00",
    restDays: [7], weeklyGoal: 4, goals: ["strength"], food: "veg", reminderMinutes: 30, injuries: [], adultConfirmed: true,
    measurements: [{ date: "2026-01-05", heightCm: 160, weightKg: 60 }],
  } });
  expect(reply.status()).toBe(200);
}
const homeOf = async (page: Page) => (await (await page.request.get("/api/v1/home")).json()) as HomeView;
const readable = (page: Page) => page.evaluate(() => document.cookie);

test("a sample person starts without a name, stays after a reload, and leaves", async ({ page }) => {
  await page.goto("/login?demo");
  await expect(page.getByRole("listitem")).toHaveCount(2);
  await card(page, /Asha, about to work out/).click();
  await page.waitForURL("**/app/home");
  expect((await homeOf(page)).displayName).toBe("Asha");
  // No script can read the session any more.
  expect(await readable(page)).not.toContain("maaya_auth");
  await page.reload();
  await expect(page).toHaveURL(/\/app\/home$/);
  await page.goto("/login");
  await expect(page).toHaveURL(/\/app\/home$/);

  await page.request.delete("/api/v1/session", { headers: { origin: origin() } });
  await page.goto("/app/home");
  await expect(page).toHaveURL(/\/login$/);
  await card(page, /Ravi/).click();
  await page.waitForURL("**/app/home");
  expect((await homeOf(page)).displayName).toBe("Ravi");
});

test("somebody who starts fresh gets the first questions, and can keep the plan in an account", async ({ page, browser }) => {
  await page.goto("/login?demo");
  await button(page, "Set it up yourself").click();
  await page.waitForURL("**/app/onboarding");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("");
  await expect(button(page, "Choose another person")).toBeVisible();
  await setUp(page);
  const workout = (await homeOf(page)).next!.id;

  await page.goto("/app/settings");
  await expect(page.getByText("You are a guest.")).toBeVisible();
  await button(page, "Make an account").click();
  const sheet = page.getByRole("dialog", { name: "Make an account" });
  await expect(sheet).toContainText("calls of Tara");
  const email = newEmail();
  await sheet.getByLabel("Email").fill(email);
  await sheet.getByLabel("Password", { exact: true }).fill(PASSWORD);
  const toOurServer: string[] = [];
  page.on("request", (request) => request.url().startsWith(origin()) && toOurServer.push(request.postData() ?? ""));
  await sheet.getByRole("button", { name: "Make an account" }).click();
  await expect(page.getByText(`You are logged in as ${email}.`)).toBeVisible();
  expect(toOurServer.join()).not.toContain(PASSWORD);
  expect(await readable(page)).not.toContain("maaya_auth");
  expect((await homeOf(page)).next!.id).toBe(workout);

  const other = await browser.newContext({ baseURL: origin() });
  await invite(other);
  const second = await other.newPage();
  await second.goto("/login");
  await send(second, "Log in", email);
  await second.waitForURL("**/app/home");
  expect((await homeOf(second)).next!.id).toBe(workout);
  await other.close();
});

test("a made-up person is not offered to keep their days", async ({ page }) => {
  await page.goto("/login?demo");
  await card(page, /Asha, about to work out/).click();
  await page.waitForURL("**/app/home");
  await page.goto("/app/settings");
  await expect(page.getByText("Your account starts fresh, without the days of Asha.")).toBeVisible();
  await expect(button(page, "Make an account")).toHaveCount(0);
});

test("a changed session is asked to sign in again, and can", async ({ page, context }) => {
  await context.addCookies([{ name: "maaya_auth", value: "base64-eyJhY2Nlc3NfdG9rZW4iOiJhLmIuYyJ9", url: origin(), httpOnly: true }]);
  await page.goto("/app/home");
  await expect(page).toHaveURL(/\/login$/);
  await card(page, /Asha, about to work out/).click();
  await page.waitForURL("**/app/home");
});

test("a new person signs up, logs out, and logs in to the same plan", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Log in or sign up" })).toBeFocused();
  await expect(page.getByRole("listitem")).toHaveCount(2);
  const toOurServer: string[] = [];
  page.on("request", (request) => request.url().startsWith(origin()) && toOurServer.push(`${request.url()} ${request.postData() ?? ""}`));
  const email = await signUp(page);
  expect(toOurServer.join()).not.toMatch(new RegExp(`${PASSWORD}|${email}`));
  expect(await readable(page)).not.toContain("maaya_auth");
  await expect(button(page, "Leave the setup")).toBeVisible();
  await page.goto("/login");
  await expect(page).toHaveURL(/\/app\/onboarding$/);

  await setUp(page);
  await page.goto("/app/home");
  await expect(page.getByText("Welcome Tara")).toBeVisible();
  await expect(page.getByText("Demo", { exact: true })).toHaveCount(0);
  await page.goto("/app/settings");
  await expect(button(page, "Switch person")).toHaveCount(0);
  await button(page, "Log out").click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/app/home");
  await expect(page).toHaveURL(/\/login$/);

  await send(page, "Log in", ` ${email.toUpperCase()} `);
  await page.waitForURL("**/app/home");
  expect((await homeOf(page)).displayName).toBe("Tara");
});

test("a real person is not told that this is a demo", async ({ page }) => {
  await signUp(page);
  await page.getByLabel("Name", { exact: true }).fill("Tara");
  await page.getByLabel("Date of birth").fill("1998-05-05");
  await button(page, "All good, next").click();
  await expect(page.getByRole("textbox", { name: "Height, in cm" })).toBeVisible();
  await expect(page.getByText("You are a guest here")).toHaveCount(0);
});

test("a guest is asked for made-up numbers", async ({ page }) => {
  await page.goto("/login?demo");
  await button(page, "Set it up yourself").click();
  await page.waitForURL("**/app/onboarding");
  await page.getByLabel("Name", { exact: true }).fill("Tara");
  await page.getByLabel("Date of birth").fill("1998-05-05");
  await button(page, "All good, next").click();
  await expect(page.getByText("You are a guest here, so use sample numbers")).toBeVisible();
});

test("the form works with the keyboard, and tells password managers what it wants", async ({ page }) => {
  await page.goto("/login");
  const email = page.getByLabel("Email");
  await expect(email).toHaveAttribute("autocomplete", "username");
  await expect(email).toHaveAttribute("type", "email");
  await expect(password(page)).toHaveAttribute("autocomplete", "current-password");
  await expect(button(page, "Log in")).toBeEnabled();
  await button(page, "Sign up").press("Enter");
  await expect(password(page)).toHaveAttribute("autocomplete", "new-password");
  await expect(email).toBeFocused();
  await page.keyboard.type("no address");
  await page.keyboard.press("Tab");
  await page.keyboard.type("short");
  await page.keyboard.press("Enter");
  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription("Enter your email address, such as name@mail.com.");
  await expect(password(page)).toHaveAccessibleDescription(/Use at least 8 characters\./);
  await email.fill(newEmail());
  await password(page).fill(PASSWORD);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(password(page)).toHaveAttribute("type", "text");
  await password(page).press("Enter");
  await page.waitForURL("**/app/onboarding");
});

test("a refusal does not say whether an address has an account", async ({ page }) => {
  const email = await signUp(page);
  await button(page, "Leave the setup").click();
  await button(page, "Log out").click();
  await expect(page).toHaveURL(/\/login$/);
  const refused = page.getByText("This email address and password do not work together. Check both and try again.");
  await send(page, "Log in", email, "test-wrong-password");
  await expect(refused).toBeInViewport({ ratio: 1 });
  await expect(password(page)).toHaveValue("test-wrong-password");
  await page.getByLabel("Email").fill(newEmail());
  await expect(button(page, "Log in")).toBeEnabled();
  await button(page, "Log in").click();
  await expect(refused).toBeVisible();
  await send(page, "Sign up", email);
  await expect(page.getByText("We could not make an account with this email address.")).toBeVisible();
  await choose(page, "Log in");
  await page.getByText("Forgot your password?").click();
  await expect(page.getByText("We cannot give you a new password yet")).toBeVisible();
});

test("trouble is explained, what was typed stays, and nobody signs up twice", async ({ page, context }) => {
  await page.goto("/login");
  const answer = (status: number, json: object) => page.route("**/auth/v1/signup", (route) => route.fulfill({ status, json }), { times: 1 });
  await answer(422, { code: "email_provider_disabled" });
  const email = newEmail();
  await send(page, "Sign up", email);
  await expect(page.getByText("Accounts are not open yet. Try the demo for now.")).toBeVisible();
  await answer(429, { code: "over_request_rate_limit" });
  await button(page, "Sign up").click();
  await expect(page.getByText("Too many tries. Wait a few minutes, then try again.")).toBeVisible();
  await answer(200, { id: "x", identities: [] });
  await button(page, "Sign up").click();
  await expect(page.getByText("Look in your mail for a link from us")).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByText("You are offline. We will try again when you are back.")).toBeVisible();
  await button(page, "Sign up").click();
  await expect(page.getByText("We could not connect. Check your internet and try again.")).toBeVisible();
  await context.setOffline(false);

  // Supabase has made the account, and our own server does not hear of it.
  let count = 0;
  page.on("request", (request) => request.url().endsWith("/auth/v1/signup") && request.method() === "POST" && count++);
  await page.route("**/api/v1/session", (route) => route.abort(), { times: 1 });
  await button(page, "Sign up").click();
  await expect(page.getByText("We could not connect. Check your internet and try again.")).toBeVisible();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/session", async (route) => { await held; await route.continue(); }, { times: 1 });
  await button(page, "Sign up").click();
  await expect(page.locator("button[aria-busy]")).toContainText("Signing up…");
  await expect(page.getByLabel("Email")).toHaveValue(email);
  release();
  await page.waitForURL("**/app/onboarding");
  expect(count).toBe(1);
});

test("a guest's own trouble at the sign-in service is explained, and another try works", async ({ page }) => {
  await page.goto("/login?demo");
  await page.route("**/auth/v1/signup", (route) => route.fulfill({ status: 429, json: { code: "over_request_rate_limit", message: "x" } }));
  await card(page, /Asha, about to work out/).click();
  await expect(page.getByText("Too many people started here in the last hour. Try again later.")).toBeVisible();
  await page.unroute("**/auth/v1/signup");
  await page.route("**/auth/v1/signup", (route) => route.abort());
  await card(page, /Asha, about to work out/).click();
  await expect(page.getByText("Sign-in did not finish. Try again.").last()).toBeVisible();
  await page.unroute("**/auth/v1/signup");
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
});

test("a new password counts here and logs out the other device, and deleting frees the address", async ({ page, browser }) => {
  const email = await signUp(page);
  await setUp(page);
  await page.goto("/app/settings");
  await button(page, "Change password").click();
  const sheet = page.getByRole("dialog", { name: "Change password" });
  const change = async (now: string, next: string) => {
    await sheet.getByLabel("Password now").fill(now);
    await sheet.getByLabel("New password").fill(next);
    await sheet.getByRole("button", { name: "Change password" }).click();
  };
  await change("test-wrong-password", "test-second-password");
  await expect(sheet.getByText("That is not your password now. Check it and try again.")).toBeVisible();
  await change(PASSWORD, "short");
  await expect(sheet.getByText("Use at least 8 characters.")).toBeVisible();
  await change(PASSWORD, "test-second-password");
  await expect(page.getByText("Your password is changed. Every other device is logged out.")).toBeVisible();
  await page.reload();
  await expect(page.getByText(`You are logged in as ${email}.`)).toBeVisible();

  const other = await browser.newContext({ baseURL: origin() });
  await invite(other);
  const second = await other.newPage();
  await second.goto("/login");
  await send(second, "Log in", email);
  await expect(second.getByText("do not work together")).toBeVisible();
  await send(second, "Log in", email, "test-second-password");
  await second.waitForURL("**/app/home");
  await other.close();

  await button(page, "Delete my data").click();
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await button(page, "Delete everything").click();
  await expect(page.getByText("Your data is deleted.")).toBeVisible();
  await send(page, "Log in", email, "test-second-password");
  await expect(page.getByText("do not work together")).toBeVisible();
  await send(page, "Sign up", email);
  await page.waitForURL("**/app/onboarding");
});

test("two people in two browsers see only their own page", async ({ page, browser }) => {
  const other = await browser.newContext({ baseURL: origin() });
  await invite(other);
  const second = await other.newPage();
  for (const [one, name] of [[page, /Asha, about to work out/], [second, /Ravi/]] as const) {
    await one.goto("/login?demo");
    await card(one, name).click();
    await one.waitForURL("**/app/home");
  }
  const names = () => Promise.all([page, second].map(async (one) => (await homeOf(one)).displayName));
  expect(await names()).toEqual(["Asha", "Ravi"]);
  await Promise.all([page.reload(), second.reload()]);
  expect(await names()).toEqual(["Asha", "Ravi"]);
  await other.close();
});

for (const mode of ["Sign up", "Log in", "demo"] as const) test(`fits small screens and large text: ${mode}`, async ({ page }) => {
  await page.goto(mode === "demo" ? "/login?demo" : "/login");
  if (mode !== "demo") await choose(page, mode);
  // Only what can be tapped: the letters and the rings of the picture lie on each other on purpose.
  const check = async (where: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), where).toBe(true);
    for (const one of await page.locator("main :is(button, a, input:not([type=radio], [type=checkbox]))").all()) {
      await one.scrollIntoViewIfNeeded();
      // Scrolling stops at whole pixels, so an edge can be out by a part of one.
      await expect(one, where).toBeInViewport({ ratio: 0.98 });
    }
  };
  for (const size of SMALL) {
    await page.setViewportSize(size);
    await check(`${size.width} x ${size.height}`);
  }
  await page.addStyleTag({ content: "html { font-size: 200% !important }" });
  await check("large text");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/signin-${mode.replaceAll(/\W/g, "")}.png`, fullPage: true });
});

test("the account in Settings fits large text, also with a long address", async ({ page }) => {
  await page.setViewportSize(SMALL[0]!);
  await signUp(page);
  await setUp(page);
  await page.goto("/app/settings");
  await expect(button(page, "Log out")).toBeVisible();
  await largeText(page);
  await expectReachable(page, "account");
  await button(page, "Change password").click();
  await expectSheetFits(page, "change password");
  await page.keyboard.press("Escape");
  await button(page, "Log out").click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto("/login?demo");
  await button(page, "Set it up yourself").click();
  await page.waitForURL("**/app/onboarding");
  await setUp(page);
  await page.goto("/app/settings");
  await button(page, "Make an account").click();
  await largeText(page);
  await expectSheetFits(page, "make an account");
});

for (const large of [false, true]) test(`a refusal in a sheet of Settings is in view on a small screen, large text ${large}`, async ({ page }) => {
  await page.setViewportSize(SMALL[1]!);
  const taken = await signUp(page);
  await setUp(page);
  await page.goto("/app/settings");
  if (large) await largeText(page);
  const sheet = page.getByRole("dialog");
  await button(page, "Change password").click();
  await sheet.getByLabel("Password now").fill("test-wrong-password");
  await sheet.getByLabel("New password").fill("test-second-password");
  await sheet.getByRole("button", { name: "Change password" }).click();
  await expect(sheet.getByText("That is not your password now. Check it and try again.")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await button(page, "Log out").click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto("/login?demo");
  await button(page, "Set it up yourself").click();
  await page.waitForURL("**/app/onboarding");
  await setUp(page);
  await page.goto("/app/settings");
  if (large) await largeText(page);
  await button(page, "Make an account").click();
  await sheet.getByLabel("Email").fill(taken);
  await sheet.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await sheet.getByRole("button", { name: "Make an account" }).click();
  await expect(sheet.getByText("We could not make an account with this email address. Check it, or use another one.")).toBeInViewport({ ratio: 1 });
});

test("a guest whose first try had worked without an answer hears which address counts", async ({ page }) => {
  await page.goto("/login?demo");
  await button(page, "Set it up yourself").click();
  await page.waitForURL("**/app/onboarding");
  await setUp(page);
  await page.goto("/app/settings");
  await button(page, "Make an account").click();
  const sheet = page.getByRole("dialog");
  const [first, second] = [newEmail(), newEmail()];
  const make = async (email: string) => {
    await sheet.getByLabel("Email").fill(email);
    await sheet.getByRole("button", { name: "Make an account" }).click();
  };
  await page.route("**/api/v1/session/guest", (route) => route.request().method() === "PUT" ? route.abort() : route.continue());
  await sheet.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await make(first);
  await expect(sheet.getByText("We could not connect.")).toBeVisible();
  await page.unroute("**/api/v1/session/guest");
  await make(second);
  await expect(sheet.getByText(`Log in with ${first} and the password you typed first.`)).toBeVisible();
  await sheet.getByRole("button", { name: "OK" }).click();
  await expect(page.getByText(`You are logged in as ${first}.`)).toBeVisible();
});

test("this device goes on ringing after a new password, and a server that fails is told", async ({ page }) => {
  // A browser that has said yes to notifications. No push service takes part.
  await page.addInitScript((address) => {
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    let key: BufferSource = new Uint8Array([1]).buffer;
    const make = () => ({ options: { applicationServerKey: key }, endpoint: address, unsubscribe: async () => true, toJSON: () => ({ endpoint: address, keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) } }) }) as unknown as PushSubscription;
    PushManager.prototype.getSubscription = async () => make();
    PushManager.prototype.subscribe = async (options) => {
      key = Uint8Array.from(options!.applicationServerKey as Uint8Array).buffer;
      return make();
    };
  }, `https://fcm.googleapis.com/fcm/send/test-${randomUUID()}`);
  const devices = async () => ((await (await page.request.get("/api/v1/devices")).json()) as { devices: unknown[] }).devices.length;
  await signUp(page);
  await setUp(page);
  await page.goto("/app/settings");
  await expect.poll(devices).toBe(1);
  await page.route("**/api/v1/session", (route) => route.abort(), { times: 1 });
  await button(page, "Change password").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Password now").fill(PASSWORD);
  await sheet.getByLabel("New password").fill("test-second-password");
  await sheet.getByRole("button", { name: "Change password" }).click();
  await expect(sheet.getByText("your other devices may still be logged in")).toBeVisible();
  const saved = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/api/v1/devices"));
  await sheet.getByRole("button", { name: "Log out the other devices" }).click();
  await expect(page.getByText("Your password is changed. Every other device is logged out.")).toBeVisible();
  await saved;
  await expect.poll(devices).toBe(1);
});

test("an account that has no plan yet can be deleted", async ({ page }) => {
  await page.setViewportSize(SMALL[1]!);
  const email = await signUp(page);
  await expect(button(page, "Delete my account")).toHaveCount(0);
  await largeText(page);
  await expectReachable(page, "first questions");
  await button(page, "Leave the setup").click();
  await expectSheetFits(page, "leave");
  await button(page, "Delete my account").click();
  await expectSheetFits(page, "delete");
  await button(page, "Keep my data").click();
  await expect(page.getByLabel("Name", { exact: true })).toBeVisible();
  await button(page, "Leave the setup").click();
  await button(page, "Delete my account").click();
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await button(page, "Delete everything").click();
  await expect(page.getByText("Your data is deleted.")).toBeVisible();
  await send(page, "Log in", email);
  await expect(page.getByText("do not work together")).toBeVisible();
});
