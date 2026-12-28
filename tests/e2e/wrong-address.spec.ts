import { randomUUID } from "node:crypto";
import { expectReachable, largeText, SMALL } from "./layout";
import { expect, type Page, test } from "./test";

test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

async function signIn(page: Page) {
  const headers = { origin: test.info().project.use.baseURL! };
  await page.context().request.post("/api/v1/invite", { data: { code: "test-invite" }, headers });
  await page.context().request.post("/api/v1/session", { data: { persona: "sample_beginner" }, headers });
}
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
async function goHome(page: Page) {
  await page.getByRole("link", { name: "Go to Home" }).click();
  await expect(page).toHaveURL(/\/app\/home$/);
  await expect(page.getByText("Welcome Asha")).toBeVisible();
}
async function fits(page: Page) {
  const before = page.viewportSize()!;
  await largeText(page);
  for (const size of SMALL) {
    await page.setViewportSize(size);
    await expectReachable(page, `${size.width} x ${size.height}`);
  }
  await page.setViewportSize(before);
}

test("a wrong address below /app says so and leads home", async ({ page }) => {
  await signIn(page);
  for (const path of ["/app/nowhere", "/app/home/deeper"]) {
    expect((await page.goto(path))?.status(), path).toBe(404);
    await expect(heading(page, "We could not find that page.")).toBeVisible();
  }
  await fits(page);
  await goHome(page);
});

test("/app alone is home", async ({ page }) => {
  await signIn(page);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/app\/home$/);
  await expect(page.getByText("Welcome Asha")).toBeVisible();
});

test("an error on a page says so and leads home", async ({ page }) => {
  await signIn(page);
  // An answer that no page can show.
  await page.route("**/api/v1/home", (route) => route.fulfill({ json: {} }));
  await page.goto("/app/home");
  await expect(heading(page, "Something went wrong on our side.")).toBeVisible();
  await fits(page);
  await page.unroute("**/api/v1/home");
  await goHome(page);
});

test("a wrong address outside /app says nothing about the product, and a stranger at one below /app is sent to sign in", async ({ page }) => {
  expect((await page.goto("/nowhere"))?.status()).toBe(404);
  // Only what can be read: the scripts of the page name its files.
  expect(await page.locator("body").innerText()).not.toMatch(/coach|call|voice|camera|sarvam|sample|workout/i);
  await expect(page.getByRole("link")).toHaveCount(0);
  await page.goto("/app/nowhere");
  await page.getByRole("link", { name: "Go to Home" }).click();
  await expect(page).toHaveURL(/\/login$/);
});
