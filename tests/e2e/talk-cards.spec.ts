import { randomUUID } from "node:crypto";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { DraftEntry } from "@/contracts/logs";
import type { Proposal, TalkReply, TalkRequest } from "@/contracts/talk";
import { expectReachable, expectSheetFits, largeText, SMALL } from "./layout";
import { expect, type Page, test } from "./test";

test.describe.configure({ timeout: 60_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

async function send<T>(page: Page, path: string, data: unknown): Promise<T> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: { origin: test.info().project.use.baseURL! } });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return (await response.text().then((text) => (text ? JSON.parse(text) : null))) as T;
}
const read = async <T>(page: Page, path: string): Promise<T> => (await page.context().request.get(`/api/v1${path}`)).json() as Promise<T>;

/** Signs in as the person with a workout, which is moved to today when it is not. */
async function today(page: Page, calls = false): Promise<WorkoutView> {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona: "sample_beginner" });
  if (calls) await send(page, "/consents", { kind: "calls", granted: true });
  let { next } = await read<HomeView>(page, "/home");
  if (!next!.when.startsWith("today")) {
    ({ home: { next } } = await send<{ home: HomeView }>(page, `/workouts/${next!.id}/decision`, { action: "move", to: { inMinutes: 5 } }));
  }
  return read(page, `/workouts/${next!.id}`);
}
const stateOf = async (page: Page, { id }: WorkoutView) => (await read<WorkoutView>(page, `/workouts/${id}`)).state;

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const card = (page: Page, name: string) => page.getByRole("log").getByRole("region", { name, exact: true });
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${process.env.SHOTS}/cards-${name}-${page.viewportSize()!.width}.png`, fullPage: true });
};
const entry = (exerciseId: string | null, said: string, ...reps: (number | null)[]): DraftEntry =>
  ({ exerciseId, said, check: false, sets: reps.map((n) => ({ reps: n, holdSeconds: null, weightKg: null, check: n === null })) });

/** Opens the chat, where a tap on a chip gives this answer of the server. */
async function offer(page: Page, propose: Proposal): Promise<TalkRequest[]> {
  const asked: TalkRequest[] = [];
  await page.route(/\/api\/v1\/talk$/, (route) => {
    asked.push(route.request().postDataJSON() as TalkRequest);
    return route.fulfill({ json: { say: "Is this right?", line: null, askPain: null, propose } satisfies TalkReply });
  });
  await page.goto("/app/talk");
  // This one is there on every day.
  await button(page, "What do I do today?").click();
  return asked;
}
const countLogs = (page: Page) => {
  const sent: Record<string, unknown>[] = [];
  page.on("request", (request) => void (request.url().endsWith("/log") && sent.push(request.postDataJSON() as Record<string, unknown>)));
  return sent;
};

test("the sets are saved with one tap, and a lost connection can be tried again", async ({ page }) => {
  const workout = await today(page);
  const [first, second] = workout.items;
  const sent = countLogs(page);
  await offer(page, { kind: "log", workoutId: workout.id, felt: "hard", entries: [entry(first!.exerciseId, "one", 10, 8), entry(second!.exerciseId, "two", 12)] });
  const sets = card(page, "Your sets");
  await expect(sets.getByRole("listitem").first()).toContainText(`${first!.name}10`);
  await expect(sets.getByLabel("Hard")).toBeChecked();
  await shot(page, "log");
  expect(await stateOf(page, workout)).not.toBe("done");

  await page.route("**/log", (route) => route.abort(), { times: 1 });
  await page.waitForTimeout(650);
  await button(page, "Save my workout").click();
  await expect(sets.getByRole("alert").filter({ hasText: "Try again" })).toBeVisible();
  await shot(page, "log-offline");
  await button(page, "Try again").dblclick();
  await expect(page.getByText("Saved ✓")).toBeVisible();
  await expect(page.getByRole("log")).toContainText(/Saved\. (That is \d+ workouts in a row|Well done)\. Shall we talk about it\?/);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({ felt: "hard", source: "voice", entries: [{ exerciseId: first!.exerciseId }, { exerciseId: second!.exerciseId, sets: [{ reps: 12 }] }] });
  expect(await stateOf(page, workout)).toBe("done");

  // Calls are off, so she asks before she rings.
  await expect(card(page, "Maaya can call you now.")).toBeVisible();
  await shot(page, "call");
  await page.waitForTimeout(650);
  await button(page, "Call me").click();
  const consent = page.getByRole("dialog", { name: "Let Maaya call you?" });
  await expect(consent).toBeVisible();
  await consent.getByRole("button", { name: "Not now" }).click();
  await page.waitForTimeout(650);
  await button(page, "Not now").click();
  await expect(card(page, "Maaya can call you now.")).toHaveCount(0);
});

test("a move without a name and a missing number are cleared up first", async ({ page }) => {
  const workout = await today(page);
  const [first, second] = workout.items;
  const sent = countLogs(page);
  await offer(page, { kind: "log", workoutId: workout.id, felt: null, entries: [entry(first!.exerciseId, "one", 10, null), entry(null, "frog things", 9)] });
  const sets = card(page, "Your sets");
  await expect(sets.getByText("Please check")).toHaveCount(2);
  await page.waitForTimeout(650);
  await button(page, "Save my workout").click();
  await expect(sets).toContainText("One move is not clear. Choose it above, or remove it.");
  await shot(page, "unknown");
  await sets.getByLabel("Which move was it?").selectOption(second!.exerciseId);
  await button(page, "Save my workout").click();
  await expect(sets).toContainText("A number is missing. Say it, or change it by hand.");

  await button(page, "Change by hand").click();
  const sheet = page.getByRole("dialog", { name: "Change your sets" });
  const box = sheet.getByLabel(`${first!.name}, set 2, `);
  await box.fill("x");
  await sheet.getByRole("button", { name: "Done", exact: true }).click();
  await expect(box).toBeFocused();
  await shot(page, "hand");
  await box.fill("7");
  await sheet.getByRole("button", { name: "Done", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(sets.getByRole("listitem").first()).toContainText("7");
  expect(sent).toHaveLength(0);
  await button(page, "Save my workout").click();
  await expect(page.getByText("Saved ✓")).toBeVisible();
  expect(sent).toHaveLength(1);
});

test("the sets of the guided workout are in the card, and go with the next words", async ({ page }) => {
  const workout = await today(page);
  const [first] = workout.items;
  await page.goto("/app/home");
  await page.evaluate(([id, exerciseId]) => localStorage.setItem(`maaya.workout.${id}`, JSON.stringify({
    done: { [exerciseId!]: [{ reps: 6 }, { reps: 5 }] }, order: [exerciseId, exerciseId], undone: [], skipped: [], restUntil: null, firstSide: null, savedAt: Date.now(),
  })), [workout.id, first!.exerciseId]);
  await page.goto("/app/talk?log=today");
  await expect(page.getByRole("log")).toContainText("You have these sets already. Is something missing?");
  await expect(card(page, "Your sets").getByRole("listitem")).toHaveCount(1);
  await page.waitForTimeout(650);
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("dialog", { name: "Leave without saving your sets?" })).toBeVisible();
  await button(page, "Stay").click();
  await button(page, "Save my workout").click();
  await expect(page.getByText("Saved ✓")).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("maaya.workout.")))).toEqual([]);
});

test("another time and no workout need a yes", async ({ page }) => {
  const workout = await today(page);
  await offer(page, { kind: "move", workoutId: workout.id, to: { day: "tomorrow", time: "07:00" }, when: "tomorrow at 7:00 AM" });
  await expect(card(page, "Move your workout to tomorrow at 7:00 AM?")).toBeVisible();
  await shot(page, "move");
  await page.waitForTimeout(650);
  await button(page, "No").click();
  await expect(card(page, "Move your workout to tomorrow at 7:00 AM?")).toHaveCount(0);
  expect((await read<HomeView>(page, "/home")).next!.id).toBe(workout.id);

  await page.unroute(/\/api\/v1\/talk$/);
  await offer(page, { kind: "move", workoutId: workout.id, to: { day: "tomorrow", time: "07:00" }, when: "tomorrow at 7:00 AM" });
  await page.waitForTimeout(650);
  await button(page, "Yes, move it").click();
  await expect(page.getByRole("log")).toContainText("Your workout is now tomorrow at 7:00 AM.");
  await expect(page.getByText("Moved ✓")).toBeVisible();
});

test("a skip changes today, and a closed workout says so", async ({ page }) => {
  const workout = await today(page);
  await offer(page, { kind: "skip", workoutId: workout.id });
  await expect(card(page, "Skip today’s workout?")).toBeVisible();
  await page.waitForTimeout(650);
  await button(page, "Yes, skip it").click();
  await expect(page.getByText("Skipped ✓")).toBeVisible();
  expect(await stateOf(page, workout)).toBe("skipped");

  await page.unroute(/\/api\/v1\/talk$/);
  await offer(page, { kind: "log", workoutId: workout.id, felt: null, entries: [entry(workout.items[0]!.exerciseId, "one", 10)] });
  await page.waitForTimeout(650);
  await button(page, "Save my workout").click();
  await expect(card(page, "Your sets")).toContainText("This workout is closed already.");
  await button(page, "Okay").click();
  await expect(card(page, "Your sets")).toHaveCount(0);
});

test("a move whose answer got lost says that the plan has changed", async ({ page }) => {
  const workout = await today(page);
  await offer(page, { kind: "move", workoutId: workout.id, to: { day: "tomorrow", time: "07:00" }, when: "tomorrow at 7:00 AM" });
  await page.route("**/decision", async (route) => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await page.waitForTimeout(650);
  await button(page, "Yes, move it").click();
  const loaded = page.waitForResponse((response) => response.url().endsWith("/api/v1/home"));
  await button(page, "Try again").click();
  await expect(page.getByRole("log")).toContainText("Your plan has changed already.");
  await loaded;
});

test("the cards fit small phones and large text", async ({ page }) => {
  const workout = await today(page);
  const entries = [...workout.items.map(({ exerciseId }) => entry(exerciseId, "one", 10, 10, 10)), entry(null, "frog things", 9)];
  for (const size of SMALL) {
    for (const isLarge of [false, true]) {
      await page.setViewportSize(size);
      await page.unroute(/\/api\/v1\/talk$/);
      await offer(page, { kind: "log", workoutId: workout.id, felt: "right", entries });
      await expect(card(page, "Your sets")).toBeVisible();
      if (isLarge) await largeText(page);
      const where = `${size.width} ${isLarge ? "large" : "normal"}`;
      await expectReachable(page, where);
      await shot(page, `fit-${isLarge ? "large" : "normal"}`);
      await button(page, "Change by hand").click();
      await expectSheetFits(page, where);
    }
  }
});
