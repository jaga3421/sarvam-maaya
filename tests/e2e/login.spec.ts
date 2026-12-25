import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

// Words that would tell a stranger what the product does.
const PRODUCT = /\bcall(?:s|ing)?\b[^(]|\bvoice|\bcamera|sarvam|\bcoach|\bworkout|\bsample (?:data|person|people)/i;

// Each test comes from its own address, because wrong codes are counted for each address.
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

test("a stranger gets the code form and nothing about the product", async ({ page, request, baseURL }) => {
  const html = await (await request.get("/login")).text();
  // The site's own address holds the word. It is the same address the visitor typed.
  expect(html.replaceAll("https://sarvam-maaya.vercel.app", "")).not.toMatch(PRODUCT);
  expect(html).toContain('<meta name="robots" content="noindex, nofollow"');
  expect(html).not.toContain("You’re in.");

  await page.goto("/login");
  await expect(page.getByRole("heading")).toHaveText("Maaya is in private testing.");
  await expect(page.getByRole("textbox")).toHaveCount(1);
  expect((await request.get("/app/lab")).status()).toBe(404);

  // Our own scripts for this page hold no product text either. Framework code uses the word "call" in its messages.
  const scripts = [...html.matchAll(/\/_next\/static\/[^"\\ ]+\.(?:js|css)/g)].map((match) => match[0]);
  expect(scripts.length).toBeGreaterThan(0);
  for (const path of new Set(scripts)) {
    const text = await (await request.get(`${baseURL}${path}`)).text();
    expect(text, path).not.toMatch(/\bvoice\b|\bcoach|sarvam|\bworkout|You’re in|You\\u2019re in/i);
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
  await expect(page.getByRole("heading", { name: "You’re in." })).toBeFocused();
  await page.reload();
  await expect(page.getByRole("heading", { name: "You’re in." })).toBeVisible();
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
  await expect(page.getByText("Too many tries. Wait a minute.")).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByRole("status")).toHaveText("You are offline. We will try again when you are back.");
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
