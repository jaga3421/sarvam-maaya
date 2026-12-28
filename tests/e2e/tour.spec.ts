import { randomUUID } from "node:crypto";
import { largeText } from "./layout";
import { expect, type Page, test } from "./test";
import type { HomeView } from "@/contracts/calls";

test.use({ tour: true });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

const tour = (page: Page) => page.getByRole("dialog", { name: "A short tour" });
const button = (page: Page, name: string) => tour(page).getByRole("button", { name, exact: true });
const hole = (page: Page) => page.getByTestId("tour-hole");
const headers = () => ({ origin: test.info().project.use.baseURL! });
async function shot(page: Page, name: string) {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tour-${name}-${page.viewportSize()!.width}.png` });
}
const invite = (page: Page) => page.context().request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: headers() });
async function chooseAsha(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: /^Asha/ }).first().click();
  await expect(page.getByText("Welcome Asha")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Not now", exact: true }).click();
}
/** Home as somebody with a plan of their own sees it. Only the server's answer is changed, and what is sent is counted. */
async function asOwn(page: Page, change: Partial<HomeView> = {}): Promise<string[]> {
  await invite(page);
  await page.context().request.post("/api/v1/session", { data: { persona: "sample_beginner" }, headers: headers() });
  const seen: string[] = [];
  await page.route("**/api/v1/home", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), demo: false, tourSeen: seen.length > 0, ...change } });
  });
  await page.route("**/api/v1/tour", (route) => {
    seen.push(route.request().method());
    return route.fulfill({ status: 204, body: "" });
  });
  await page.goto("/app/home");
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  return seen;
}
/** The bright part is where the part of the page is, and the box does not lie over it. */
async function expectAround(page: Page, target: string) {
  await expect.poll(async () => {
    const [part, bright, box] = [await page.locator(`[data-tour="${target}"]`).boundingBox(), await hole(page).boundingBox(), await tour(page).getByRole("status").boundingBox()];
    if (!part || !bright || !box) return "missing";
    // The round button of "Call Maaya" reaches over the top of its link.
    const over = target === "call-maaya" ? 20 : 0;
    if (Math.abs(part.x - 6 - bright.x) > 1 || Math.abs(part.y - over - 6 - bright.y) > 1) return "beside";
    return box.y >= bright.y + bright.height || box.y + box.height <= bright.y ? "good" : "over";
  }, { message: target }).toBe("good");
}

test("a demo person sees six steps after each choice, and a tap on a bright part only goes on", async ({ page }) => {
  await invite(page);
  await chooseAsha(page);
  const sent: string[] = [];
  page.on("request", (request) => void (request.method() === "POST" && sent.push(request.url())));
  for (const [index, target] of ["today", "talk-now", "workout-done", "streak", "plan", "call-maaya"].entries()) {
    await expect(tour(page)).toContainText(`${index + 1} of 6`);
    await expectAround(page, target);
    await shot(page, target);
    await expect(button(page, "Don’t show again")).toHaveCount(0);
    const { x, y, width, height } = (await hole(page).boundingBox())!;
    if (target !== "streak") await page.mouse.click(x + width / 2, y + Math.min(height / 2, 60));
    else await button(page, "Next").press("Enter");
  }
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The room that a step needed at the end of the page is gone again.
  expect(await page.evaluate(() => document.body.style.paddingBottom)).toBe("");
  await expect(page).toHaveURL(/\/app\/home$/);
  expect(sent.filter((url) => /\/(calls|tour|consents)$/.test(url))).toEqual([]);
  await page.reload();
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await expect(tour(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Switch person" }).click();
  await page.waitForURL("**/login**");
  await chooseAsha(page);
  await expect(tour(page)).toBeVisible();
});

test("Escape skips it for this tab, and the menu shows it again", async ({ page }) => {
  const seen = await asOwn(page);
  await expect(button(page, "Next")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(page, "Skip")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tour(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
  expect(seen).toEqual([]);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Show the tour again" }).click();
  await expect(tour(page)).toContainText("1 of 6");
});

for (const way of ["Done", "Don’t show again"]) test(`somebody with an own plan sees it once, until "${way}"`, async ({ page, context }) => {
  const seen = await asOwn(page);
  if (way === "Done") for (let step = 1; step < 6; step++) await button(page, "Next").click();
  await button(page, way).click();
  await expect(tour(page)).toHaveCount(0);
  await expect.poll(() => seen).toEqual(["POST"]);
  // A new tab knows only what the server says.
  const other = await context.newPage();
  await other.route("**/api/v1/home", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), demo: false, tourSeen: true } });
  });
  await other.goto("/app/home");
  await expect(other.getByText("Welcome Asha")).toBeVisible();
  await expect(tour(other)).toHaveCount(0);
});

test("the server remembers that it was seen", async ({ page }) => {
  await invite(page);
  const { request } = page.context();
  await request.post("/api/v1/session", { data: { persona: "sample_beginner" }, headers: headers() });
  expect((await request.post("/api/v1/tour", { headers: headers() })).status()).toBe(204);
  expect(((await (await request.get("/api/v1/home")).json()) as HomeView).tourSeen).toBe(true);
});

test("a day without a workout has fewer steps, and nothing starts over a ringing call", async ({ page }) => {
  await asOwn(page, { restUntil: "tomorrow at 3:00 PM" });
  await expect(tour(page)).toContainText("1 of 4");
  const { next } = (await (await page.context().request.get("/api/v1/home")).json()) as HomeView;
  await page.unroute("**/api/v1/home");
  await asOwn(page, { activeCall: { id: randomUUID(), kind: "pre_workout", state: "ringing", workout: next! } });
  await expect(page.getByRole("heading", { name: "Maaya is calling" })).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
});

for (const isLarge of [false, true]) test(`every step fits a small and a turned phone${isLarge ? " with large text" : ""}`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await asOwn(page);
  if (isLarge) await largeText(page);
  for (let step = 1; step <= 6; step++) {
    const go = button(page, step === 6 ? "Done" : "Next");
    for (const size of [{ width: 740, height: 360 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(size);
      await expect(tour(page)).toContainText(`${step} of 6`);
      const box = tour(page).locator("[data-ready=true]");
      await expect.poll(async () => {
        const { x, y, width, height } = (await box.boundingBox())!;
        return x >= 0 && y >= 0 && x + width <= size.width && y + height <= size.height;
      }, { message: `step ${step} at ${size.width}` }).toBe(true);
      expect(await box.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
      await shot(page, `${step}${isLarge ? "-large" : ""}`);
      // The part that it explains is in view, also where the bar at the bottom moves with the page.
      const bright = (await hole(page).boundingBox())!;
      expect(bright.y + bright.height > 0 && bright.y < size.height, `step ${step} at ${size.width}: the part`).toBe(true);
      await go.scrollIntoViewIfNeeded();
      await expect(go).toBeInViewport({ ratio: 0.9 });
    }
    await go.click();
  }
  await expect(tour(page)).toHaveCount(0);
});

test("before the tour a demo person gets everything ready for calls on one screen, and only once", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["notifications", "microphone"], { origin: baseURL! });
  await invite(page);
  await page.goto("/login");
  await page.getByRole("button", { name: /^Asha/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Let Maaya call you" })).toBeFocused({ timeout: 20_000 });
  await expect(tour(page)).toHaveCount(0);
  await shot(page, "ready-before");
  await page.getByRole("button", { name: "Allow calls" }).click();
  await page.getByRole("button", { name: "Yes, call me" }).click();
  await expect(page.getByText("Maaya can hear you in a call.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(["Ringing", "Microphone"]);
  // The tests have no address for notifications in every browser, so the way on never waits for them.
  await shot(page, "ready-after");
  await page.getByRole("button", { name: "Go on", exact: true }).click();
  await expect(tour(page)).toBeVisible();
  await expect(page.getByText("Calls are off.")).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Let Maaya call you" })).toHaveCount(0);
});
