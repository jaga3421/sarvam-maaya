import { randomUUID } from "node:crypto";
import { expectReachable, expectSheetFits } from "./layout";
import { expect, type Page, test } from "./test";
import type { HomeView } from "@/contracts/calls";
import type { DayMark } from "@/domain/progress";
import { addDays } from "@/domain/time";

test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

async function open(page: Page, persona: string, change: (home: HomeView) => Partial<HomeView> = () => ({})): Promise<HomeView> {
  const headers = { origin: test.info().project.use.baseURL! };
  const { request } = page.context();
  await request.post("/api/v1/invite", { data: { code: "test-invite" }, headers });
  expect((await request.post("/api/v1/session", { data: { persona }, headers })).ok()).toBe(true);
  const home = (await (await request.get("/api/v1/home")).json()) as HomeView;
  const changed = { ...home, ...change(home) };
  await page.route("**/api/v1/home", (route) => route.fulfill({ json: changed }));
  await page.goto("/app/home");
  await expect(card(page)).toBeVisible();
  return changed;
}
const card = (page: Page) => page.locator("[data-tour=streak]");
const button = (page: Page, name: string) => card(page).getByRole("button", { name, exact: true });
const plan = (page: Page) => page.locator("[data-tour=plan]");
const tiles = (page: Page) => card(page).getByRole("listitem").getByRole("button");
const logLink = (page: Page) => card(page).getByRole("link", { name: "Log workout" });
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${process.env.SHOTS}/streak-${name}-${page.viewportSize()!.width}.png`, fullPage: true });
}

test("Asha: five in a row, and a tap on a day shows its sets", async ({ page }) => {
  const { days } = await open(page, "sample_beginner");
  await expect(card(page).getByRole("heading")).toHaveText("5 workouts in a row");
  await expect(card(page)).toContainText("You are building a habit.");
  await expect(card(page)).not.toContainText("Best");
  await expect(tiles(page)).toHaveCount(7);
  await expect(tiles(page).nth(5)).toHaveAccessibleName(/^\w+day \d+: done, Body strength$/);
  await expect(tiles(page).nth(2)).toHaveAccessibleName(/: rest day$/);
  await expect(tiles(page).nth(6)).toHaveAccessibleName(/: today, planned, Body strength$/);
  await expect(tiles(page).nth(6)).toHaveAttribute("aria-current", "date");
  await shot(page, "asha");

  await tiles(page).nth(5).focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("listitem")).toHaveText(days[5]!.did!.map(({ name, amounts }) => `${name}${amounts}`));
  await expect(sheet).toContainText("It felt just right.");
  await expect(sheet.getByRole("link")).toHaveCount(0);
  await shot(page, "day");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(tiles(page).nth(5)).toBeFocused();
  await tiles(page).nth(2).click();
  await expect(sheet).toContainText("Rest day.");
  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(logLink(page)).toHaveAttribute("href", "/app/talk?log=today");
});

test("Ravi: a new start without blame, and yesterday can still be told", async ({ page }) => {
  await open(page, "skipped_yesterday");
  await expect(card(page).getByRole("heading")).toHaveText("0 workouts in a row");
  await expect(card(page)).toContainText("Today is a new start.");
  await expect(card(page)).toContainText("Best: 4");
  await expect(card(page)).not.toContainText(/fail|lost|broke|skipped/i);
  await shot(page, "ravi");
  await tiles(page).nth(5).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("You missed this one. That happens.");
  await expect(sheet.getByRole("link", { name: "I did it. Tell Maaya" })).toHaveAttribute("href", "/app/talk?log=yesterday");
  await expectSheetFits(page, "a missed day");
  await shot(page, "missed");
});

test("the card shows earlier weeks and whole months, and a day of the past opens with its sets", async ({ page }) => {
  const { past, days } = await open(page, "sample_beginner");
  expect(past.length).toBeGreaterThanOrEqual(1);
  const earlier = button(page, "Earlier week");
  await expect(card(page)).toContainText("Last 7 days");
  await expect(button(page, "Later week")).toHaveAttribute("aria-disabled", "true");
  await earlier.click();
  await expect(tiles(page).first()).toHaveAccessibleName(new RegExp(`day ${Number(addDays(days[0]!.date, -7).slice(-2))}: `));
  await shot(page, "earlier");
  await tiles(page).filter({ has: page.locator("svg") }).and(page.locator("[data-mark=done]")).first().click();
  await expect(page.getByRole("dialog")).toContainText("It felt just right.");
  await expect(page.getByRole("dialog").getByRole("listitem").first()).toBeVisible();
  await page.keyboard.press("Escape");
  // As far as the first workout, and no further.
  for (let i = 0; i < 12 && (await earlier.getAttribute("aria-disabled")) === null; i++) await earlier.click();
  await expect(earlier).toHaveAttribute("aria-disabled", "true");

  await button(page, "Month").click();
  await expect(button(page, "Month")).toHaveAttribute("aria-pressed", "true");
  const all = [...past, ...days];
  const month = days.at(-1)!.date.slice(0, 7);
  await expect(tiles(page)).toHaveCount(all.filter(({ date }) => date.startsWith(month)).length);
  await expect(card(page).locator("[aria-current=date]")).toHaveCount(1);
  await shot(page, "month");
  for (const [width, size] of [[320, 100], [320, 200], [1280, 100]] as const) {
    await page.setViewportSize({ width, height: 740 });
    await page.addStyleTag({ content: `html { font-size: ${size}% !important }` });
    await expectReachable(page, `month at ${width} px, ${size}%`);
    await shot(page, `month-${size}`);
  }
  await button(page, "Week").click();
  await expect(tiles(page)).toHaveCount(7);
  await expect(card(page)).toContainText("Last 7 days");
});

test("Log workout is for yesterday when today has nothing, and away when both have nothing", async ({ page }) => {
  const resting = ({ plan: { today, tomorrow } }: HomeView) => ({ plan: { today: { ...today, mark: "rest" as const, workout: null }, tomorrow } });
  await open(page, "skipped_yesterday", resting);
  await expect(logLink(page)).toHaveAttribute("href", "/app/talk?log=yesterday");
  await expect(plan(page)).toContainText("Rest day");
  await page.unroute("**/api/v1/home");
  await open(page, "sample_beginner", resting);
  await expect(logLink(page)).toHaveCount(0);
});

test("the plan shows today and tomorrow, five moves at most", async ({ page }) => {
  const home = await open(page, "sample_beginner", ({ plan: { today, tomorrow } }) => ({
    plan: { today, tomorrow: { ...tomorrow, workout: { ...tomorrow.workout!, name: "Push day", moves: Array.from({ length: 7 }, (_, i) => ({ name: `Move ${i + 1}`, target: "2 × 10" })) } } },
  }));
  for (const { name, target } of home.plan.today.workout!.moves) await expect(plan(page).getByRole("listitem").filter({ hasText: name })).toContainText(target);
  await expect(plan(page)).toContainText("Push day");
  await expect(plan(page)).toContainText("and 2 more");
  await expect(plan(page)).not.toContainText("Move 6");
  await expect(page.getByRole("link", { name: "See my whole plan" })).toHaveAttribute("href", "/app/plan");
});

for (const [width, size] of [[320, 100], [320, 200], [360, 100], [390, 100], [430, 130], [1280, 100]] as const) {
  test(`seven tiles in one row at ${width} px and ${size}% text`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    const all: DayMark[] = ["done", "stopped", "skipped", "planned", "rest", "none", "planned"];
    await open(page, "sample_beginner", ({ days }) => ({
      streak: { current: 128, best: 365 },
      days: days.map((day, index) => ({ date: day.date, mark: all[index]!, ...(all[index] !== "rest" && all[index] !== "none" && { type: "resistance" as const }) })),
    }));
    if (size !== 100) await page.addStyleTag({ content: `html { font-size: ${size}% !important }` });
    const boxes = await tiles(page).evaluateAll((all) => all.map((tile) => {
      const { top, left, right } = tile.getBoundingClientRect();
      const inside = [...tile.querySelectorAll("span, svg")].filter((part) => part.checkVisibility() && part.getBoundingClientRect().width > 0);
      return { top, left, right, width: right - left, out: inside.filter((part) => part.getBoundingClientRect().left < left - 1 || part.getBoundingClientRect().right > right + 1).map((part) => part.textContent) };
    }));
    expect(new Set(boxes.map(({ top }) => Math.round(top))).size).toBe(1);
    for (const box of boxes) {
      expect(box.width).toBeGreaterThanOrEqual(37.5);
      expect(box.out).toEqual([]);
    }
    await shot(page, `marks-${size}`);
    await expectReachable(page, `${width} px, ${size}%`);
  });
}
