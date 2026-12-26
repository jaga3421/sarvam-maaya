import { randomUUID } from "node:crypto";
import type { HomeView } from "@/contracts/calls";
import { VOICE } from "../../playwright.config";
import { SMALL } from "./layout";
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
const google = (page: Page) => page.getByRole("button", { name: "Continue with Google" });
const homeOf = async (page: Page) => (await (await page.request.get("/api/v1/home")).json()) as HomeView;
const readable = (page: Page) => page.evaluate(() => document.cookie);

test("a sample person starts without a name, stays after a reload, and leaves", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Try it without an account" })).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveCount(4);
  await card(page, /Asha, just started/).click();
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

for (const hasGoogle of [true, false]) test(`"Start fresh" leads to the first questions without an account, ${hasGoogle ? "next to" : "and without"} Google`, async ({ page }) => {
  // The second server of this run has no Google.
  const at = hasGoogle ? origin() : VOICE.origin;
  if (!hasGoogle) await page.context().request.post(`${at}/api/v1/invite`, { data: { code: "test-invite" }, headers: { origin: at } });
  await page.goto(`${at}/login`);
  await expect(page.getByRole("listitem")).toHaveCount(4);
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(hasGoogle ? 2 : 0);
  await expect(google(page)).toHaveCount(hasGoogle ? 1 : 0);
  await card(page, /Start fresh/).click();
  await page.waitForURL("**/app/onboarding");
  await expect(page.getByRole("heading", { name: "About you" })).toBeVisible();
  await expect(page.getByLabel("Your name")).toHaveValue("");
});

test("a changed session is asked to sign in again, and can", async ({ page, context }) => {
  await context.addCookies([{ name: "maaya_auth", value: "base64-eyJhY2Nlc3NfdG9rZW4iOiJhLmIuYyJ9", url: origin(), httpOnly: true }]);
  await page.goto("/app/home");
  await expect(page).toHaveURL(/\/login$/);
  await card(page, /Asha, just started/).click();
  await page.waitForURL("**/app/home");
});

test("Google brings a new person to the first questions", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByText("Set up your own plan. Only for adults.")).toBeVisible();
  const asked = page.waitForRequest((request) => request.url().includes("/auth/v1/authorize"));
  await google(page).click();
  expect(new URL((await asked).url()).searchParams.get("prompt")).toBe("select_account");
  await page.waitForURL("**/app/onboarding");
  expect(await readable(page)).not.toContain("maaya_auth");
  await page.goto("/login");
  await expect(page).toHaveURL(/\/app\/onboarding$/);
});

test("a sign-in that did not finish says so, and both ways still work", async ({ page }) => {
  await page.goto("/auth/callback?error=access_denied&next=https://evil.test");
  await expect(page).toHaveURL(`${origin()}/login?problem=sign-in`);
  await expect(page.getByText("Sign-in did not finish. Try again.")).toBeVisible();
  await page.route("**/auth/v1/signup", (route) => route.fulfill({ status: 429, json: { code: "over_request_rate_limit", message: "x" } }));
  await card(page, /Asha, just started/).click();
  await expect(page.getByText("Too many people started here in the last hour. Try again later.")).toBeVisible();
  await page.unroute("**/auth/v1/signup");
  await page.route("**/auth/v1/signup", (route) => route.abort());
  await card(page, /Asha, just started/).click();
  await expect(page.getByText("Sign-in did not finish. Try again.").last()).toBeVisible();
  await page.unroute("**/auth/v1/signup");
  await google(page).click();
  await page.waitForURL("**/app/onboarding");
});

test("two people in two browsers see only their own page", async ({ page, browser }) => {
  const other = await browser.newContext({ baseURL: origin() });
  await invite(other);
  const second = await other.newPage();
  for (const [one, name] of [[page, /Asha, just started/], [second, /Ravi/]] as const) {
    await one.goto("/login");
    await card(one, name).click();
    await one.waitForURL("**/app/home");
  }
  const names = () => Promise.all([page, second].map(async (one) => (await homeOf(one)).displayName));
  expect(await names()).toEqual(["Asha", "Ravi"]);
  await Promise.all([page.reload(), second.reload()]);
  expect(await names()).toEqual(["Asha", "Ravi"]);
  await other.close();
});

test("fits small screens and large text", async ({ page }) => {
  await page.goto("/login");
  // Not `expectReachable`: the letters and the rings of the picture lie on each other on purpose.
  const check = async (where: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), where).toBe(true);
    for (const one of [...(await page.getByRole("listitem").getByRole("button").all()), google(page)]) {
      await one.scrollIntoViewIfNeeded();
      await expect(one, where).toBeInViewport({ ratio: 1 });
    }
  };
  for (const size of SMALL) {
    await page.setViewportSize(size);
    await check(`sign-in at ${size.width} x ${size.height}`);
  }
  await page.addStyleTag({ content: "html { font-size: 200% !important }" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "large text").toBe(true);
});
