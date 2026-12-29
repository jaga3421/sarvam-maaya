import { randomUUID } from "node:crypto";
import type { HomeView } from "@/contracts/calls";
import { expectReachable, expectSheetFits, largeText, settled, SMALL } from "./layout";
import { expect, type Page, test } from "./test";

test.describe.configure({ timeout: 60_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

async function enter(page: Page, persona = "sample_beginner"): Promise<HomeView> {
  const send = (path: string, data: unknown) =>
    page.context().request.post(`/api/v1${path}`, { data, headers: { origin: test.info().project.use.baseURL! } });
  await send("/invite", { code: "test-invite" });
  expect((await send("/session", { persona })).ok()).toBe(true);
  await send("/consents", { kind: "documents", granted: true });
  return (await page.context().request.get("/api/v1/home")).json() as Promise<HomeView>;
}
const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const days = (page: Page) => page.getByRole("main").locator("ol > li");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function open(page: Page) {
  await page.goto("/app/plan");
  await expect(days(page)).toHaveCount(7);
}
async function shot(page: Page, name: string) {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/plan-${name}-${page.viewportSize()!.width}.png`, fullPage: true });
}

for (const persona of ["sample_beginner", "after_abs_day"]) test(`seven days with the moves that home has too, for ${persona}`, async ({ page }) => {
  const home = await enter(page, persona);
  await open(page);
  await expect(title(page, "My workout plan")).toBeFocused();
  await expect(days(page).nth(0)).toContainText("Today, ");
  await expect(days(page).nth(1)).toContainText("Tomorrow, ");
  await shot(page, persona);
  // A workout that is done is no coming one any more, but home still shows it as the plan of today.
  const { workout: today, mark } = home.plan.today;
  const cards = [home.next!, ...home.upcoming, ...(mark === "done" && today ? [today] : [])];
  let shown = 0;
  for (const [ahead, date] of Array.from({ length: 7 }, (_, i) => new Date(Date.parse(home.plan.today.date) + i * 86_400_000).toISOString().slice(0, 10)).entries()) {
    const card = cards.find((one) => one.date === date);
    const day = days(page).nth(ahead);
    if (!card) {
      await expect(day).toContainText(/Rest day|No workout/);
      continue;
    }
    shown++;
    if (ahead > 0) {
      await expect(day.getByRole("listitem")).toHaveCount(0);
      await day.locator("summary").focus();
      await page.keyboard.press("Enter");
    }
    await expect(day.getByRole("listitem")).toHaveText(card.moves.map((move) => `${move.name} ${move.target}`));
    if (card.state === "done") await expect(day).toContainText("Done");
  }
  expect(shown).toBeGreaterThan(2);
  await shot(page, `${persona}-open`);

  const listed = await days(page).first().getByRole("listitem").allInnerTexts();
  await page.goto("/app/home");
  const plan = page.locator("[data-tour=plan]");
  const same = plan.locator("div").filter({ has: page.getByRole("heading", { name: "Today", exact: true }) }).last().getByRole("listitem");
  // The card has room for five.
  await expect(same).toHaveCount(Math.min(5, listed.length));
  const seen = (texts: string[]) => texts.map((text) => text.replace(/\s+/g, " ").trim());
  expect(seen(listed).slice(0, await same.count())).toEqual(seen(await same.allInnerTexts()));
});

test("a tap on a move shows its steps and its cue, here and on home", async ({ page }) => {
  const { howTo, plan } = await enter(page);
  const { name } = plan.today.workout!.moves[0]!;
  const { steps, cue } = howTo.moves[name]!;
  const sheet = page.getByRole("dialog", { name });
  for (const place of ["plan", "home"]) {
    await page.goto(`/app/${place}`);
    const move = page.getByRole("button", { name: new RegExp(`^${name}, .*How to do it$`) }).first();
    await move.click();
    // Asha speaks Tamil, and can read it in English.
    await expect(sheet.locator("ol[lang=ta]")).toBeVisible();
    for (const size of SMALL) {
      await page.setViewportSize(size);
      await expectSheetFits(page, `${place} at ${size.width}`);
    }
    await button(page, "Show in English").click();
    await expect(sheet.getByRole("listitem")).toHaveText(steps);
    await expect(sheet.getByText(cue, { exact: true })).toBeVisible();
    await shot(page, `how-${place}`);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(move).toBeFocused();
  }
});

test("a plan from paper takes its place, and Maaya’s plan comes back", async ({ page }) => {
  await enter(page);
  await open(page);
  // The fake service reads Pushups 3 x 8, Plank 2 x 30 seconds, and Skipping, which we do not know.
  await expect(page.getByRole("button", { name: /from a photo$/ })).toBeEnabled();
  await page.getByLabel("Photo or PDF").setInputFiles({ name: "plan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 plan") });
  await button(page, "Use this PDF").click();
  await expect(title(page, "Check your plan")).toBeFocused();
  await page.goBack();
  await expect(title(page, "My workout plan")).toBeFocused();
  await expect(page).toHaveURL(/\/app\/plan$/);

  await page.getByLabel("Photo or PDF").setInputFiles({ name: "plan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 plan") });
  await button(page, "Use this PDF").click();
  await button(page, "Leave out: “Skipping”").click();
  await button(page, "Use this plan").click();
  await expect(title(page, "My workout plan")).toBeFocused();
  await expect(page.getByText("Your plan is updated.")).toBeVisible();
  await expect(page.getByText("You use your own plan.")).toBeVisible();
  const own = days(page).locator("details").first();
  await own.locator("summary").click();
  await expect(own.getByRole("listitem")).toHaveText([/^(Knee p|P)ush-up 3 × 8$/, "Plank 2 × 30 s"]);
  await shot(page, "own");

  await button(page, "Go back to Maaya’s plan").click();
  await page.getByRole("dialog").getByRole("button", { name: "Use Maaya’s plan" }).click();
  await expect(page.getByText("Do you have a workout plan on paper?")).toBeVisible();
  await expect(button(page, "Go back to Maaya’s plan")).toHaveCount(0);
  await expect(title(page, "My workout plan")).toBeFocused();
});

test("without a connection it says so, and tries again", async ({ page }) => {
  await enter(page);
  await page.route("**/api/v1/home", (route) => route.abort());
  await page.goto("/app/plan");
  await expect(page.getByText("We could not connect.")).toBeVisible();
  await page.unroute("**/api/v1/home");
  await button(page, "Try again").click();
  await expect(days(page)).toHaveCount(7);
});

test("fits small phones and large text", async ({ page }) => {
  await enter(page);
  for (const isLarge of [false, true]) {
    for (const size of [...SMALL, { width: 740, height: 360 }]) {
      await page.setViewportSize(size);
      await open(page);
      if (isLarge) await largeText(page);
      await page.locator("details").evaluateAll((all) => all.forEach((one) => { (one as HTMLDetailsElement).open = true; }));
      await settled(page);
      await expectReachable(page, `${size.width}${isLarge ? ", large text" : ""}`);
      await shot(page, isLarge ? "large" : "small");
    }
  }
});
