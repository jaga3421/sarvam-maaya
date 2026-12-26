import { expect, test } from "./test";

test("the intro page loads and says nothing about the product", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const loaded: string[] = [];
  page.context().on("request", (request) => loaded.push(new URL(request.url()).pathname));

  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Showing up is easier when someone notices.");
  await expect(page.locator("canvas.mover")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/\bcalls?\b|voice|camera|sarvam|sample/i);
  await expect(page.locator('a[href^="/app"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // The installable app belongs to the product pages. A visitor here gets no trace of it.
  await expect(page.locator('link[rel="manifest"], link[rel="apple-touch-icon"]')).toHaveCount(0);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  expect(loaded.filter((path) => /webmanifest|sw\.js/.test(path))).toEqual([]);
  expect(errors).toEqual([]);
});

test("a visitor can log in or continue as a guest", async ({ page, context, baseURL }) => {
  // This server asks for a code. Without one, the same pages follow.
  await context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: { origin: baseURL! } });
  await page.goto("/");
  const [login, guest] = [page.getByRole("link", { name: "Log in or sign up" }), page.getByRole("link", { name: "Continue as guest" })];
  await expect(guest).toBeInViewport({ ratio: 1 });
  expect((await guest.boundingBox())!.y).toBeGreaterThan((await login.boundingBox())!.y);
  await guest.click();
  await expect(page).toHaveURL(/\/login\?guest$/);
  await expect(page.getByRole("listitem").getByRole("button")).toHaveCount(5);
  await expect(page.getByText("Accounts are not open yet.")).toHaveCount(0);

  await page.goto("/");
  await login.click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("listitem").getByRole("button")).toHaveCount(5);
});
