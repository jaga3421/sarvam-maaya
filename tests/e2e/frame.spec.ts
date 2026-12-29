import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "./test";
import { expectReachable, expectSheetFits, largeText, settled, SMALL } from "./layout";

test.describe.configure({ timeout: 60_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

const PAGES = [["home", "Home"], ["plan", "Workout plan"], ["form-check", "Spotter"], ["settings", "Settings"]] as const;
const LONG = "m".repeat(40);
const bar = (page: Page) => page.getByRole("navigation", { name: "Main" });
const menu = (page: Page) => page.getByRole("dialog", { name: "Menu" });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function send(page: Page, method: "post" | "put", path: string, data: unknown): Promise<void> {
  const reply = await page.context().request[method](`/api/v1${path}`, { data, headers: { origin: test.info().project.use.baseURL! } });
  expect(reply.ok(), `${path}: ${reply.status()}`).toBe(true);
}
async function enter(page: Page, persona = "sample_beginner"): Promise<void> {
  await send(page, "post", "/invite", { code: "test-invite" });
  await send(page, "post", "/session", { persona });
}
/** Somebody who has set up a plan of their own, without the pages of the setup. */
async function enterFresh(page: Page, displayName = "Tara"): Promise<void> {
  await enter(page, "fresh_start");
  await send(page, "put", "/profile", {
    displayName, timeZone: "Asia/Kolkata", language: { code: "en", mix: false }, experience: "new", equipment: ["mat"], workoutTime: "19:00", callTime: "08:00",
    restDays: [7], weeklyGoal: 4, goals: ["strength"], injuries: [], food: "veg", reminderMinutes: 30, adultConfirmed: true,
    measurements: [{ date: "2026-12-20", heightCm: 162, weightKg: 64 }],
  });
}
async function open(page: Page, place: string): Promise<void> {
  await page.goto(`/app/${place}`);
  await expect(page.locator("main:not([aria-busy=true]) h1").first()).toBeVisible();
}
async function shot(page: Page, name: string, fullPage = false) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/frame-${name}-${page.viewportSize()!.width}.png`, fullPage });
}

test("five places in the bar, the active one is marked, and the round button opens the chat", async ({ page }) => {
  await enter(page);
  for (const [place, name] of PAGES) {
    await open(page, place);
    await expect(bar(page).getByRole("link")).toHaveCount(5);
    await expect(bar(page).locator("[aria-current=page]")).toHaveCount(1);
    await expect(bar(page).getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.getByText("Welcome Asha")).toBeVisible();
    await expect(page.getByRole("banner").getByText("Demo", { exact: true })).toBeVisible();
    await shot(page, place);
  }
  await bar(page).getByRole("link", { name: "Workout plan" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "My workout plan" })).toBeFocused();
  await bar(page).getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/talk$/);
});

test("the name and the menu stay at the top while the page scrolls", async ({ page }) => {
  await enter(page);
  for (const place of ["home", "settings"]) {
    await open(page, place);
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    expect((await page.getByRole("banner").boundingBox())!.y).toBe(0);
    await shot(page, `${place}-scrolled`);
    await button(page, "Menu").click();
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press("Escape");
  }
});

test("nothing hides under the bar, on small windows, sideways and with large text", async ({ page }) => {
  await enterFresh(page, LONG);
  for (const isLarge of [false, true]) {
    for (const size of [...SMALL, { width: 360, height: 640 }, { width: 740, height: 360 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(size);
      for (const place of PAGES.map(([one]) => one)) {
        await open(page, place);
        if (isLarge) await largeText(page);
        await settled(page);
        const where = `${place} at ${size.width} × ${size.height}${isLarge ? ", large text" : ""}`;
        await expectReachable(page, where);
        const cut = await page.locator("header, nav[aria-label=Main]").evaluateAll((bars) => bars.flatMap((one) => [...one.querySelectorAll("a, button, span, p")])
          .filter((element) => {
            const { left, right } = element.getBoundingClientRect();
            const isWelcome = element.textContent!.startsWith("Welcome");
            return left < -0.5 || right > window.innerWidth + 0.5 || (!isWelcome && element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).display !== "inline");
          }).map((element) => element.textContent));
        expect(cut, where).toEqual([]);
        await shot(page, `${place}${isLarge ? "-large" : ""}-${size.height}`);
      }
    }
  }
});

test("a short name is whole with large text on the smallest phone", async ({ page }) => {
  await enter(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, "home");
  await largeText(page);
  await settled(page);
  const welcome = page.getByText("Welcome Asha");
  expect(await welcome.evaluate(({ scrollWidth, clientWidth, scrollHeight, clientHeight }) => scrollWidth <= clientWidth && scrollHeight <= clientHeight + 1)).toBe(true);
  await shot(page, "short-name-large");
});

for (const letter of ["m", "மா"]) test(`a name of 40 letters, such as ${letter}, stays on the page`, async ({ page }) => {
  await enterFresh(page, letter.repeat(40 / letter.length));
  await open(page, "home");
  await expect(page.getByText(`Welcome ${letter}`)).toBeVisible();
  await expect(button(page, "Menu")).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, `name-${letter.length}`);
});

test("the menu works by keyboard, and closes with Escape and Back", async ({ page }) => {
  await enter(page);
  await open(page, "home");
  await button(page, "Menu").focus();
  await page.keyboard.press("Enter");
  await expect(menu(page)).toBeVisible();
  await shot(page, "menu");
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  await expect(button(page, "Menu")).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(menu(page)).toBeVisible();
  await page.goBack();
  await expect(menu(page)).toBeHidden();
  await expect(page).toHaveURL(/\/app\/home$/);

  await button(page, "Menu").click();
  await menu(page).getByRole("link", { name: "About me" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await expect(menu(page)).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/home$/);
  await expect(menu(page)).toBeHidden();
});

test("the menu asks for the tour, and closes on the page that it leads to", async ({ page }) => {
  await enter(page);
  await open(page, "settings");
  await button(page, "Menu").click();
  await button(page, "About me").click();
  await expect(menu(page)).toBeHidden();
  await expect(page).toHaveURL(/\/app\/settings$/);
  await button(page, "Menu").click();
  await expect(menu(page).getByRole("link", { name: "See the introduction again" })).toHaveAttribute("href", "/app/onboarding?again=1");
  await button(page, "Show the tour again").click();
  await expect(page).toHaveURL(/\/app\/home$/);
  // tour.spec.ts has the rest.
  expect(await page.evaluate(() => sessionStorage["maaya.tour"])).toBe("1");
});

test("the menu fits, also with large text", async ({ page }) => {
  await enterFresh(page);
  for (const size of [...SMALL, { width: 740, height: 360 }]) {
    await page.setViewportSize(size);
    await open(page, "home");
    await largeText(page);
    await button(page, "Menu").click();
    await expectSheetFits(page, `the menu at ${size.width}`);
  }
});

test("a demo person can switch from the menu, and a failed try says so", async ({ page }) => {
  await enter(page);
  await open(page, "form-check");
  await page.route("**/api/v1/session", (route) => (route.request().method() === "DELETE" ? route.abort() : route.continue()));
  await button(page, "Menu").click();
  await menu(page).getByRole("button", { name: "Switch person" }).click();
  await expect(menu(page)).toContainText("We could not connect.");
  await page.unroute("**/api/v1/session");
  await menu(page).getByRole("button", { name: "Switch person" }).click();
  await expect(page).toHaveURL(/\/login/);
});

test("somebody with their own plan is no demo, and is told what leaving means", async ({ page }) => {
  await enterFresh(page);
  await open(page, "home");
  await expect(page.getByText("Welcome Tara")).toBeVisible();
  await expect(page.getByRole("banner").getByText("Demo", { exact: true })).toHaveCount(0);
  await button(page, "Menu").click();
  await expect(menu(page)).toContainText("nobody can open this plan again");
});

test("no bars in the workout and the setup, and a stranger goes to the sign-in page", async ({ page }) => {
  await page.goto("/app/form-check");
  await expect(page).toHaveURL(/\/login/);
  await enter(page);
  await page.goto("/app/live");
  await expect(page.getByRole("main")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await page.context().clearCookies({ name: /^maaya_(session|auth)/ });
  await enter(page, "fresh_start");
  await page.goto("/app/plan");
  await expect(page).toHaveURL(/\/app\/onboarding$/);
  await expect(page.getByRole("main")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});

test("advice about pain hides the bars", async ({ page }) => {
  await enter(page);
  await open(page, "settings");
  await expect(bar(page)).toBeVisible();
  await button(page, "Add").click();
  await page.getByRole("dialog").getByRole("radio", { name: "Knee" }).check();
  await page.getByRole("dialog").getByRole("radio", { name: "No", exact: true }).check();
  await page.getByRole("dialog").getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Take care of it" })).toBeVisible();
  await expect(bar(page)).toBeHidden();
  await expect(button(page, "Menu")).toBeHidden();
  await button(page, "Okay").click();
  await expect(bar(page)).toBeVisible();
});
