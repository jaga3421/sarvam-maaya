import { randomUUID } from "node:crypto";
import { expect, test } from "./test";

// Words that would tell a stranger what the product does.
const PRODUCT = /\bcall(?:s|ing)?\b[^(]|\bvoice|\bcamera|sarvam|\bcoach|\bworkout|\bsample (?:data|person|people)/i;

// Text for invited visitors.
const PEOPLE = /\b(?:Asha|Ravi)\b|Who do you want|Look around|Getting ready/;

// Each test comes from its own address, because wrong codes are counted for each address.
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

test("a stranger gets the code form and nothing about the product", async ({ page, request, baseURL }) => {
  const html = await (await request.get("/login")).text();
  // The site's own address holds the word. It is the same address the visitor typed.
  expect(html.replaceAll("https://sarvam-maaya.vercel.app", "")).not.toMatch(PRODUCT);
  expect(html).toContain('<meta name="robots" content="noindex, nofollow"');
  expect(html).not.toMatch(PEOPLE);

  await page.goto("/login");
  await expect(page.getByRole("heading")).toHaveText("Maaya is in private testing.");
  await expect(page.getByRole("textbox")).toHaveCount(1);
  expect((await request.get("/app/lab")).status()).toBe(404);

  // Our own scripts for this page hold no product text either. Framework code uses the word "call" in its messages.
  const scripts = [...html.matchAll(/\/_next\/static\/[^"\\ ]+\.js/g)].map((match) => match[0]);
  expect(scripts.length).toBeGreaterThan(0);
  for (const path of new Set(scripts)) {
    const text = await (await request.get(`${baseURL}${path}`)).text();
    expect(text, path).not.toMatch(/\bvoice\b|\bcoach|sarvam|\bworkout/i);
    expect(text, path).not.toMatch(PEOPLE);
  }
});

test("a wrong code is refused and kept, and the right one opens the door", async ({ page }) => {
  await page.goto("/login");
  const code = page.getByLabel("Invite code");
  const go = page.getByRole("button", { name: "Continue" });

  await go.click();
  await expect(page.getByText("Enter your invite code.")).toBeVisible();

  await code.fill("nope");
  await go.click();
  await expect(page.getByText("That code did not work.")).toBeVisible();
  await expect(code).toHaveValue("nope");
  await expect(code).toBeFocused();
  await expect(code).toHaveAccessibleDescription("That code did not work.");

  await code.fill("test-invite");
  await go.click();
  await expect(page.getByRole("heading", { name: "Who do you want to be?" })).toBeFocused();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Who do you want to be?" })).toBeVisible();
  expect((await page.goto("/app/lab"))?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Lab" })).toBeVisible();
});

test("a changed cookie is refused", async ({ page, context, baseURL }) => {
  expect((await context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: { origin: baseURL! } })).status()).toBe(204);
  const [cookie] = await context.cookies();
  await context.addCookies([{ ...cookie!, value: `${cookie!.value.slice(0, -3)}AAA` }]);
  await page.goto("/login");
  await expect(page.getByLabel("Invite code")).toBeVisible();
});

test("too many tries and a lost connection are explained", async ({ page, context }) => {
  await page.goto("/login");
  const code = page.getByLabel("Invite code");
  await code.fill("nope");
  for (let i = 0; i < 10; i++) {
    const reply = page.waitForResponse("**/api/v1/invite");
    await code.press("Enter");
    expect((await reply).status()).toBe(403);
    await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
  }
  await code.press("Enter");
  await expect(page.getByText("Too many tries. Try again in a few minutes.")).toBeVisible();

  await context.setOffline(true);
  const offline = page.getByRole("status").getByText("You are offline. We will try again when you are back.");
  await expect(offline).toBeInViewport({ ratio: 1 });
  const go = page.getByRole("button", { name: "Continue" });
  for (const top of [0, 10_000]) {
    await page.evaluate((y) => window.scrollTo(0, y), top);
    const [message, button] = [await offline.boundingBox(), await go.boundingBox()];
    expect(message!.y + message!.height).toBeLessThanOrEqual(button!.y);
  }
  await expect(go).toBeInViewport({ ratio: 1 });
  await code.press("Enter");
  await expect(page.getByText("We could not connect. Check your internet and try again.")).toBeVisible();
  await expect(code).toHaveValue("nope");
});

test("fits the screen at twice the text size", async ({ page }) => {
  await page.goto("/login");
  await page.addStyleTag({ content: "html { font-size: 200% !important }" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Continue" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "Continue" })).toBeInViewport({ ratio: 1 });
});

for (const isLoaded of [true, false]) test(`the sets of the person before are gone${isLoaded ? "" : ", also when the script for that does not load"}`, async ({ page, context, baseURL }) => {
  await context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: { origin: baseURL! } });
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  const left = () => page.evaluate(() => Object.keys(localStorage).filter((key) => /workout|leftovers/.test(key)));
  await page.evaluate(() => localStorage.setItem("maaya.workout.old", JSON.stringify({ done: { squat: [{ reps: 8 }] }, skipped: [], savedAt: Date.now() })));
  // From here on only the pages of the person who signs in are loaded.
  if (!isLoaded) await page.route("**/_next/static/**", (route) => route.abort());
  const signedIn = page.waitForResponse("**/api/v1/session");
  await page.getByRole("listitem").getByRole("button").first().click();
  await signedIn;
  if (isLoaded) await expect.poll(left).toEqual([]);
  else {
    await page.waitForTimeout(1_000);
    expect(await left()).toContain("maaya.leftovers");
    await page.unroute("**/_next/static/**");
  }
  await page.goto("/app/live?start=1");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect.poll(left).not.toContain("maaya.workout.old");
  expect(await left()).not.toContain("maaya.leftovers");
});

test("choosing a person starts a session, and a visitor with one is sent on", async ({ page, context, baseURL }) => {
  const headers = { origin: baseURL! };
  await context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers });
  await page.goto("/login");
  const cards = page.getByRole("listitem").getByRole("button");
  await expect(cards).toHaveCount(2);
  await expect(page.getByText("Look around with Asha or Ravi, or set up your own. You need no account.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // A failure is explained, and the same card can be tried again.
  await page.route("**/api/v1/session", (route) => route.abort(), { times: 1 });
  await cards.last().click();
  const problem = page.getByText("We could not connect. Check your internet and try again.");
  await expect(problem).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Try again" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("Getting ready…")).toHaveCount(0);
  expect(await problem.evaluate((element) => document.activeElement !== document.body && document.activeElement!.contains(element))).toBe(true);
  await page.route("**/api/v1/session", (route) => route.abort(), { times: 1 });
  await cards.first().click();
  await expect(problem).toBeVisible();

  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/session", async (route) => { await held; await route.continue(); }, { times: 1 });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(cards.first()).toContainText("Getting ready…");
  await expect(cards.nth(1)).toBeDisabled();
  release();
  await page.waitForURL("**/app/home");

  const home = await (await context.request.get("/api/v1/home")).json();
  expect(home).toMatchObject({ displayName: "Asha", streak: { current: 5, best: 5 } });
  await page.goto("/login");
  await expect(page).toHaveURL(/\/app\/home$/);

  expect((await context.request.delete("/api/v1/session", { headers })).status()).toBe(204);
  await page.goto("/login");
  await page.getByRole("button", { name: "Set it up yourself" }).click();
  await page.waitForURL("**/app/onboarding");
});

test("the bar of the phone has the colour of the picture on both pages", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const look = () => page.evaluate(() => [document.querySelector("meta[name=theme-color]")?.getAttribute("content"), getComputedStyle(document.documentElement).backgroundColor]);
  for (const address of ["/", "/login"]) {
    await page.goto(address);
    expect(await look(), address).toEqual(["#ffb300", "rgb(255, 179, 0)"]);
  }
});
