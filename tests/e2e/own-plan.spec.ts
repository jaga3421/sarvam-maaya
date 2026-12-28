import { randomUUID } from "node:crypto";
import type { HomeView } from "@/contracts/calls";
import type { PlanDraft, PlanMove } from "@/contracts/documents";
import type { ProfileView } from "@/contracts/profile";
import { expectColumn, expectReachable, largeText, SMALL, WINDOWS } from "./layout";
import { REAL } from "./mic";
import { expect, type Page, test } from "./test";

// The fake service always reads: Pushups 3 x 8, Plank 2 x 30 seconds, and Skipping 50, which we do not know.

test.describe.configure({ timeout: 90_000 });
// The real Document AI reads a real picture in real-voice.spec.ts.
test.skip(REAL, "Its page is made up by the stand-in.");
test.beforeEach(async ({ context, page, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  const send = (path: string, data: unknown) => context.request.post(`/api/v1${path}`, { data, headers: { origin: baseURL! } });
  await send("/invite", { code: "test-invite" });
  await send("/session", { persona: "sample_beginner" });
  await send("/consents", { kind: "documents", granted: true });
  await page.goto("/app/settings");
});

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const box = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const row = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });
const homeOf = async (page: Page) => (await page.context().request.get("/api/v1/home")).json() as Promise<HomeView>;
const ownPlanOf = async (page: Page) => ((await (await page.context().request.get("/api/v1/profile")).json()) as ProfileView).ownPlan;
async function readPhoto(page: Page) {
  await expect(page.getByRole("button", { name: /from a photo$/ })).toBeEnabled();
  await page.getByLabel("Photo or PDF").setInputFiles({ name: "plan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 plan") });
  await button(page, "Use this PDF").click();
  await expect(title(page, "Check your plan")).toBeFocused();
}
async function shot(page: Page, name: string) {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/own-plan-${name}-${page.viewportSize()!.width}.png`, fullPage: true });
}

const move = (exerciseId: string | null, said: string, more: Partial<PlanMove> = {}): PlanMove =>
  ({ exerciseId, said, check: false, sets: 3, reps: 10, holdSeconds: null, weightKg: null, ...more });
/** Another page than the one the fake service knows. */
const answerWith = (page: Page, days: PlanDraft["days"], more: Partial<PlanDraft> = {}) =>
  page.route("**/api/v1/documents/result", (route) => route.fulfill({
    json: { state: "done", draft: { kind: "plan", days, emptyDays: [], hasMore: false, isCut: false, ...more } satisfies PlanDraft },
  }));

test("the person checks the page, says what we do not know, and trains by their own plan until they go back", async ({ page }) => {
  await readPhoto(page);
  await shot(page, "review");
  await expect(page.getByText("This plan is from your paper. Maaya has not checked if it is right for you.")).toBeVisible();
  await expect(box(page, "Push-up, sets")).toHaveValue("3");
  await expect(box(page, "Push-up, reps")).toHaveValue("8");
  await expect(box(page, "Plank, seconds")).toHaveValue("30");
  await expect(page.getByText("We do not know “Skipping”. Choose the closest move, or leave it out.")).toBeVisible();

  // Nothing is saved while a move is unknown.
  await button(page, "Use this plan").click();
  const unknown = box(page, "Move for “Skipping”");
  await expect(unknown).toBeFocused();
  await expect(unknown).toHaveAccessibleDescription("Choose a move, or leave it out.");
  expect(await ownPlanOf(page)).toBeUndefined();

  await unknown.selectOption("Squat");
  await expect(box(page, "Squat, reps")).toHaveValue("50");
  await expect(box(page, "Squat, sets")).toHaveAccessibleDescription(/Our suggestion: sets/);
  await box(page, "Squat, reps").fill("51");
  await button(page, "Use this plan").click();
  await expect(box(page, "Squat, reps")).toBeFocused();
  await expect(box(page, "Squat, reps")).toHaveAccessibleDescription("Enter 1 to 50 reps.");
  await box(page, "Squat, reps").fill("12");

  // A failed save keeps everything.
  await page.route("**/api/v1/plan", (route) => route.abort(), { times: 1 });
  await button(page, "Use this plan").click();
  await expect(page.getByText("We could not connect.")).toBeVisible();
  const sent = page.waitForRequest((request) => request.url().endsWith("/api/v1/plan"));
  await button(page, "Use this plan").click();
  expect((await sent).postData()).not.toMatch(/Skipping|Pushups|Day 1/);
  await expect(title(page, "Settings")).toBeVisible();
  await expect(page.getByText(/^Your plan is updated\. Next workout: /)).toBeVisible();
  await expect(page.getByText("You use your own plan.")).toBeVisible();
  expect((await ownPlanOf(page))?.days).toEqual([{ items: [
    { exerciseId: "push_up", sets: 3, reps: 8 }, { exerciseId: "plank", sets: 2, holdSeconds: 30 }, { exerciseId: "squat", sets: expect.any(Number), reps: 12 },
  ] }]);

  await page.goto("/app/home");
  await expect(page.getByText("Your own plan")).toBeVisible();
  await shot(page, "home");

  await page.goto("/app/settings");
  await button(page, "Go back to Maaya’s plan").click();
  await page.getByRole("dialog").getByRole("button", { name: "Use Maaya’s plan" }).click();
  await expect(page.getByText("Do you have a workout plan on paper?")).toBeVisible();
  await expect(button(page, "Go back to Maaya’s plan")).toBeHidden();
  expect(await ownPlanOf(page)).toBeUndefined();
  expect((await homeOf(page)).next).not.toHaveProperty("isOwn");
});

test("Back and the plain button save nothing and return to Settings", async ({ page }) => {
  await readPhoto(page);
  await page.goBack();
  await expect(title(page, "Settings")).toBeVisible();
  await readPhoto(page);
  await button(page, "Keep Maaya’s plan").click();
  await expect(title(page, "Settings")).toBeVisible();
  await expect(page).toHaveURL(/\/app\/settings$/);
  expect(await ownPlanOf(page)).toBeUndefined();
});

test("it says what the page lacks, what is doubtful and what is not right for the person", async ({ page }) => {
  await answerWith(page, [
    { label: "Monday", moves: [move("squat", "Sqats", { check: true }), move("reverse_lunge", "Lunges"), move("glute_bridge", "Bridges", { weightKg: 20 })] },
    { label: "Friday", moves: [move("reverse_lunge", "Lunges")] },
  ], { emptyDays: ["Wednesday"] });
  await readPhoto(page);
  await expect(page.getByText("We found no exercises for Wednesday. Please check the page.")).toBeVisible();
  await expect(page.getByText("Is this right? Your page says “Sqats”.")).toBeVisible();
  await expect(row(page, "Reverse lunge").first()).toContainText("For later: a harder move");
  await expect(row(page, "Reverse lunge").first().getByRole("textbox")).toHaveCount(0);
  await expect(page.getByText("We leave out the 20 kg. This move has no weight here.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Friday" })).toContainText("No move is left on this day, so we leave the day out.");
  await shot(page, "doubts");

  for (const size of [...SMALL, ...WINDOWS]) {
    await page.setViewportSize(size);
    await expectColumn(page, `${size.width}`);
    await expectReachable(page, `${size.width}`);
  }
  await page.setViewportSize(SMALL[1]!);
  await largeText(page);
  await expectReachable(page, "large text");
  await shot(page, "large");

  await button(page, "Leave out: Squat").click();
  await button(page, "Leave out: Glute bridge").click();
  await expect(page.getByText("There is no move left that is right for you now, so this plan cannot be used.")).toBeVisible();
  await expect(button(page, "Use this plan")).toBeHidden();
  await button(page, "Put back: Squat").click();
  await button(page, "Use this plan").click();
  await expect(title(page, "Settings")).toBeVisible();
  expect((await ownPlanOf(page))?.days).toHaveLength(1);
});
