import { expect, test } from "@playwright/test";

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
  await expect(page.locator('a[href*="login"], a[href^="/app"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // The installable app belongs to the product pages. A visitor here gets no trace of it.
  await expect(page.locator('link[rel="manifest"], link[rel="apple-touch-icon"]')).toHaveCount(0);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  expect(loaded.filter((path) => /webmanifest|sw\.js/.test(path))).toEqual([]);
  expect(errors).toEqual([]);
});
