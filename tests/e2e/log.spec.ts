import { randomUUID } from "node:crypto";
import { expect, type Page, stayWithTheLog, test } from "./test";
import type { CallTicket, HomeView, WorkoutView } from "@/contracts/calls";
import type { ProfileView } from "@/contracts/profile";
import { expectColumn, expectReachable, largeText, SMALL, WINDOWS } from "./layout";
import { buildScript } from "@/domain/script/build";

test.describe.configure({ timeout: 90_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

const origin = () => ({ origin: test.info().project.use.baseURL! });
async function send<T>(page: Page, path: string, data: unknown): Promise<T> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: origin() });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return (await response.text().then((text) => (text ? JSON.parse(text) : null))) as T;
}
const read = async <T>(page: Page, path: string): Promise<T> => (await page.context().request.get(`/api/v1${path}`)).json() as Promise<T>;

/** Signs in as the sample beginner and gives the workout of today. */
async function today(page: Page, calls = false): Promise<WorkoutView> {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona: "sample_beginner" });
  if (calls) await send(page, "/consents", { kind: "calls", granted: true });
  let { next } = await read<HomeView>(page, "/home");
  // Late in the evening the sample person's workout is already tomorrow's, and cannot be logged yet.
  if (!next!.when.startsWith("today")) {
    ({ home: { next } } = await send<{ home: HomeView }>(page, `/workouts/${next!.id}/decision`, { action: "move", to: { inMinutes: 5 } }));
  }
  return read(page, `/workouts/${next!.id}`);
}
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const box = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const stateOf = async (page: Page, { id }: WorkoutView) => (await read<WorkoutView>(page, `/workouts/${id}`)).state;
const kept = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("maaya.workout.")));
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/log-${name}-${page.viewportSize()!.width}.png`, fullPage: true });
}
/** Opens the log to type in, for someone who trained without the app. */
async function didTrain(page: Page) {
  await page.goto("/app/live?log=1");
  await expect(heading(page, "How did it go?")).toBeVisible();
}
/** Every log that reaches the server. */
function countLogs(page: Page): string[] {
  const sent: string[] = [];
  page.on("request", (request) => void (request.url().endsWith("/log") && sent.push(request.postData() ?? "")));
  return sent;
}

test("from the last set to the ring, on one page", async ({ page }) => {
  const workout = await today(page, true);
  await page.goto("/app/home");
  await page.getByRole("link", { name: "Start workout" }).click();
  await box(page, "Reps done").fill("9");
  await button(page, "Set 1 done").click();
  await button(page, "Skip rest").click();
  await stayWithTheLog(page);
  await button(page, "Finish").click();
  await expect(heading(page, "How did it go?")).toBeVisible();
  const [address, length] = await page.evaluate(() => [location.href, history.length]);
  await expect(box(page, "Knee push-up, set 1, reps")).toHaveValue("9");
  await expect(box(page, "Knee push-up, set 2, reps")).toHaveValue("");
  await box(page, "Knee push-up, set 2, reps").fill("8");
  await box(page, "Note (optional)").fill("Good music today.");
  await page.getByLabel("Just right", { exact: true }).click();
  await shot(page, "form");
  expect(await stateOf(page, workout)).toBe("in_progress");

  await page.route("**/log", (route) => route.abort(), { times: 1 });
  await button(page, "Confirm and save").click();
  await expect(page.getByText("We could not connect.")).toBeVisible();
  expect(await stateOf(page, workout)).toBe("in_progress");
  await expect(box(page, "Knee push-up, set 2, reps")).toHaveValue("8");
  await expect(box(page, "Note (optional)")).toHaveValue("Good music today.");
  await expect(page.getByLabel("Just right", { exact: true })).toBeChecked();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("music");

  await button(page, "Confirm and save").click();
  await expect(heading(page, "Saved.")).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveText(["Knee push-up9, 8"]);
  await expect(page.getByText("Maaya will call in a few seconds.")).toBeVisible();
  await shot(page, "saved");
  expect(await kept(page)).toEqual([]);
  await expect(heading(page, "Maaya is calling")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("After your workout", { exact: true })).toBeVisible();
  await button(page, "Answer").click();
  await expect(page.getByText("Well done, Asha. Workout finished.")).toBeVisible();
  expect(await page.evaluate(() => [location.href, history.length])).toEqual([address, length]);
});

test("a reply that got lost does not log twice", async ({ page }) => {
  const workout = await today(page);
  const before = await read<HomeView>(page, "/home");
  await didTrain(page);
  await button(page, /^As planned: 10 reps/).first().click();
  await page.route("**/log", async (route) => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await button(page, "Confirm and save").click();
  await expect(page.getByText("We could not connect.")).toBeVisible();
  expect(await stateOf(page, workout)).toBe("done");
  await button(page, "Confirm and save").click();
  await expect(heading(page, "Saved.")).toBeVisible();
  // Nobody agreed to calls, so nothing is promised.
  await expect(page.getByText(/coach/i)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
  const { streak } = await read<HomeView>(page, "/home");
  expect(streak.current).toBe(before.streak.current + 1);
});

test("numbers that cannot be read stop the log, and an empty one offers to skip", async ({ page }) => {
  const workout = await today(page);
  const sent = countLogs(page);
  await didTrain(page);
  await expect(button(page, "Skip this workout")).toHaveCount(0);
  await button(page, "Confirm and save").click();
  await expect(page.getByText("Enter at least one set to save your workout.")).toBeVisible();
  await expect(button(page, "Skip this workout")).toBeVisible();
  const second = box(page, "Squat, set 2, reps");
  await second.fill("8 reps");
  await button(page, "Confirm and save").click();
  await expect(second).toBeFocused();
  await expect(second).toHaveValue("8 reps");
  await expect(page.getByText("Enter a whole number from 0 to 200, or leave it empty.")).toBeVisible();
  await second.fill("");
  await button(page, "Confirm and save").click();
  await button(page, "Skip this workout").click();
  await expect(heading(page, "No workout today")).toBeVisible();
  expect(await stateOf(page, workout)).toBe("skipped");
  expect(sent).toEqual([]);
});

test("a note about pain asks once, with the place filled in, and the log is still saved", async ({ page }) => {
  const workout = await today(page);
  await didTrain(page);
  await box(page, "Squat, set 1, reps").fill("8");
  await box(page, "Note (optional)").fill("My knee hurts a bit");
  await button(page, "Confirm and save").click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Did something hurt?" })).toBeVisible();
  expect(await stateOf(page, workout)).not.toBe("done");
  await expect(sheet.getByLabel("Knee", { exact: true })).toBeChecked();
  await expect(sheet.getByLabel("Yes", { exact: true })).not.toBeChecked();
  await expect(sheet.getByLabel("No", { exact: true })).not.toBeChecked();
  await shot(page, "pain");
  await sheet.getByLabel("No", { exact: true }).click();
  await sheet.getByRole("button", { name: "Continue" }).click();
  await expect(heading(page, "Take care of it")).toBeVisible();
  await button(page, "Okay").click();
  await expect(heading(page, "Saved.")).toBeVisible();
  expect(await stateOf(page, workout)).toBe("done");
  const { profile } = await read<ProfileView>(page, "/profile");
  expect(profile!.injuries).toMatchObject([{ area: "knee", source: "log", cleared: false }]);
});

test("a note that only sounds like pain can be cleared up", async ({ page }) => {
  const workout = await today(page);
  await didTrain(page);
  await box(page, "Squat, set 1, reps").fill("8");
  await box(page, "Note (optional)").fill("No pain at all");
  await button(page, "Confirm and save").click();
  await page.getByRole("dialog").getByRole("button", { name: "No, nothing hurts" }).click();
  await expect(heading(page, "Saved.")).toBeVisible();
  expect(await stateOf(page, workout)).toBe("done");
  expect((await read<ProfileView>(page, "/profile")).profile!.injuries).toEqual([]);
});

/** Plays the service that looks for pain in other words. `answer` null: it never answers. */
async function senses(page: Page, answer: boolean | null | "error"): Promise<string[]> {
  const asked: string[] = [];
  await page.route("**/notes/pain", async (route) => {
    asked.push((route.request().postDataJSON() as { note: string }).note);
    if (answer === null) return;
    await (answer === "error" ? route.fulfill({ status: 500, body: "no" }) : route.fulfill({ json: { ask: answer } }));
  });
  return asked;
}

test("pain in other words asks once before anything is saved, and the answer counts", async ({ page }) => {
  const workout = await today(page);
  const sent = countLogs(page);
  const asked = await senses(page, true);
  await didTrain(page);
  await expect(box(page, "Note (optional)")).toHaveAccessibleDescription("Tell Maaya how it went. She also looks for signs of pain or feeling faint.");
  await box(page, "Squat, set 1, reps").fill("8");
  // No word of our own list, so the model is asked.
  await box(page, "Note (optional)").fill("There was a zing down the back of my leg");
  await button(page, "Confirm and save").click();
  const sheet = page.getByRole("dialog", { name: "Did something hurt?" });
  await expect(sheet).toBeVisible();
  expect(sent).toEqual([]);
  // Closed without an answer: the next Confirm asks again.
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await button(page, "Confirm and save").click();
  await sheet.getByRole("button", { name: "No, nothing hurts" }).click();
  await expect(heading(page, "Saved.")).toBeVisible();
  expect(asked).toEqual(["There was a zing down the back of my leg"]);
  expect(await stateOf(page, workout)).toBe("done");
});

test("a note with a word for pain is not sent on, and a log without a note asks nobody", async ({ page }) => {
  await today(page);
  const asked = await senses(page, true);
  await didTrain(page);
  await box(page, "Squat, set 1, reps").fill("8");
  await box(page, "Note (optional)").fill("My knee hurts a bit");
  await button(page, "Confirm and save").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await box(page, "Note (optional)").fill("");
  await button(page, "Confirm and save").click();
  await expect(heading(page, "Saved.")).toBeVisible();
  expect(asked).toEqual([]);
});

for (const answer of [null, "error"] as const) test(`the question comes once when the check gives ${answer ?? "no answer"}, and then the log is saved with the numbers that are there`, async ({ page }) => {
  const workout = await today(page);
  const sent = countLogs(page);
  const asked = await senses(page, answer);
  await didTrain(page);
  await box(page, "Squat, set 1, reps").fill("8");
  await box(page, "Note (optional)").fill("Good day");
  const from = Date.now();
  await button(page, "Confirm and save").click();
  if (answer === null) await box(page, "Squat, set 1, reps").fill("9");
  const sheet = page.getByRole("dialog", { name: "Did something hurt?" });
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  // 2 seconds for the check, and some for a slow machine.
  expect(Date.now() - from).toBeLessThan(5_000);
  await expect(sheet.getByText("We ask because of your note.")).toBeVisible();
  expect(sent).toEqual([]);
  // The first try to save is lost. The same note does not bring the question again.
  await page.route("**/log", (route) => route.abort(), { times: 1 });
  await sheet.getByRole("button", { name: "No, nothing hurts" }).click();
  await expect(sheet).toBeHidden();
  await expect.poll(() => sent.length).toBe(1);
  await expect(button(page, "Confirm and save")).toBeEnabled();
  await button(page, "Confirm and save").click();
  await expect(heading(page, "Saved.")).toBeVisible();
  await expect(sheet).toBeHidden();
  expect(sent.at(-1)).toContain(answer === null ? '"reps":9' : '"reps":8');
  expect(asked).toEqual(["Good day"]);
  expect(await stateOf(page, workout)).toBe("done");
});

test("leaving while the note is checked saves nothing", async ({ page }) => {
  const workout = await today(page);
  const sent = countLogs(page);
  await senses(page, null);
  await didTrain(page);
  await box(page, "Squat, set 1, reps").fill("8");
  await box(page, "Note (optional)").fill("Good day");
  await button(page, "Confirm and save").click();
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(/\/app\/home/);
  await page.waitForTimeout(2_500);
  expect(sent).toEqual([]);
  expect(await stateOf(page, workout)).not.toBe("done");
});

for (const typed of ["8", "many"]) test(`an urgent answer comes before anything else is saved, with "${typed}" typed`, async ({ page }) => {
  const workout = await today(page);
  const sent = countLogs(page);
  await didTrain(page);
  // Also with a number that cannot be read: the question does not wait for it.
  await box(page, "Squat, set 1, reps").fill(typed);
  await box(page, "Note (optional)").fill("tightness in my chest");
  await button(page, "Confirm and save").click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Did something hurt?" })).toBeVisible();
  expect(sent).toEqual([]);
  await sheet.getByLabel("Yes", { exact: true }).click();
  await sheet.getByRole("button", { name: "Continue" }).click();
  await expect(heading(page, "Get help now")).toBeVisible();
  await expect(page.getByRole("link", { name: "Call 112" })).toBeVisible();
  await button(page, "Close").click();
  await expect(heading(page, "Rest now")).toBeVisible();
  await expect.poll(() => stateOf(page, workout)).toBe("skipped");
  expect(sent).toEqual([]);
});

test("the sets survive a closed app, and counted ones cannot be changed", async ({ page, context }) => {
  const workout = await today(page);
  await page.goto("/app/live?start=1");
  await box(page, "Reps done").fill("7");
  await button(page, "Set 1 done").click();
  await expect(heading(page, "Rest")).toBeVisible();
  await page.close();
  const at = Date.now();
  await context.request.post(`/api/v1/workouts/${workout.id}/sets`, { headers: origin(), data: {
    id: randomUUID(), workoutId: workout.id, exerciseId: "push_up", variant: "knee", source: "simulated", reps: 5, faultyReps: {},
    startedAt: new Date(at - 60_000).toISOString(), endedAt: new Date(at).toISOString(),
    perRep: Array.from({ length: 5 }, (_, index) => ({ index, angles: {}, faults: [] })),
  } });
  const again = await context.newPage();
  await again.goto("/app/live");
  await stayWithTheLog(again);
  await button(again, "Finish").click();
  await expect(box(again, "Knee push-up, set 1, reps")).toHaveValue("7");
  await expect(again.getByText("5 reps, counted")).toBeVisible();
  await expect(box(again, "Knee push-up, set 2, reps")).toHaveCount(0);
  await button(again, "Confirm and save").click();
  await expect(again.getByRole("listitem")).toHaveText(["Knee push-up7, 5"]);
});

test("after the workout the chat has the sets, and Back does not lead into the workout again", async ({ page }) => {
  await today(page);
  await page.goto("/app/home");
  await page.getByRole("link", { name: "Start workout" }).click();
  await box(page, "Reps done").fill("9");
  await button(page, "Set 1 done").click();
  await button(page, "Skip rest").click();
  await button(page, "Finish").click();
  await expect(page).toHaveURL(/\/app\/talk\?log=today$/);
  const sets = page.getByRole("region", { name: "Your sets" });
  await expect(sets.getByRole("listitem")).toHaveText([/^Knee push-up.*9/]);
  await shot(page, "chat");
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/home$/);
});

test("\"I did train\" in a call ends it and opens the log", async ({ page }) => {
  const workout = await today(page, true);
  await send(page, "/calls", { kind: "pre_workout", delaySeconds: 0 });
  await expect.poll(async () => (await read<HomeView>(page, "/home")).activeCall?.state).toBe("ringing");
  // In handoff 1 no second call rings for a workout that is still open, so this call gets that script here.
  const { steps, start } = buildScript({ kind: "post_workout" }, { user_name: "Asha", workout_status: "not_logged" } as never, "");
  const script = { start, steps: steps.map((step) => ({ ...step, say: step.say.map((line, i) => ({ ...line, sig: `${step.id}${i}` })) })) };
  await page.route("**/answer", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as CallTicket), script } });
  });
  await page.route("**/speech", (route) => route.fulfill({ status: 502, body: "" }));
  // The first try to end the call is lost. The log that opens now must not lose the end.
  await page.route("**/finish", (route) => route.abort(), { times: 1 });
  const finished = page.waitForResponse((response) => response.url().endsWith("/finish") && response.ok());
  await page.goto("/app/live");
  const address = page.url();
  await button(page, "Answer").click();
  await expect(page.getByText("There is no workout saved for today, and that is okay.")).toBeVisible();
  await shot(page, "did-train");
  await button(page, "I did train").click({ timeout: 20_000 });
  await expect(heading(page, "How did it go?")).toBeVisible();
  await finished;
  expect(page.url()).toBe(address);
  await box(page, "Squat, set 1, reps").fill("8");
  await button(page, "Confirm and save").click();
  await expect(heading(page, "Saved.")).toBeVisible();
  expect(await stateOf(page, workout)).toBe("done");
});

test("a second call that nobody answers is a plain line on home", async ({ page }) => {
  test.setTimeout(150_000);
  const { id } = await today(page, true);
  await send(page, `/workouts/${id}/log`, { entries: [{ exerciseId: "squat", sets: [{ reps: 8 }] }], source: "typed" });
  // The ring starts after 10 seconds and lasts for a minute.
  await expect.poll(async () => (await read<HomeView>(page, "/home")).missedCall, { timeout: 110_000, intervals: [3_000] }).not.toBeNull();
  await page.goto("/app/home");
  await expect(page.getByText(/^Maaya called you today at \d+:\d\d [AP]M\.$/)).toBeVisible();
  // Only the squats are logged.
  await expect(page.getByRole("heading", { name: /^You did 1 of \d moves\. That counts\.$/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Workout done" })).toHaveCount(0);
  await shot(page, "missed");
});

test("the log fits the phone, also with large text", async ({ page }) => {
  await today(page);
  await didTrain(page);
  await page.addStyleTag({ content: "html { font-size: 200% }" });
  await shot(page, "large");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

for (const [name, sizes] of [["wide", WINDOWS], ["large", SMALL]] as const) for (const size of sizes) {
  test(`the log and the saved page fit ${size.width} x ${size.height}${name === "large" ? " with large text" : ""}`, async ({ page }) => {
    await page.setViewportSize(size);
    await today(page);
    await didTrain(page);
    const check = async (where: string) => {
      if (name === "large") await largeText(page);
      await shot(page, `${name}-${where}`);
      if (name === "wide") await expectColumn(page, where);
      await expectReachable(page, where);
    };
    await expect(page.locator("main")).toHaveCSS("pointer-events", "auto");
    await check("log");
    await box(page, "Squat, set 1, reps").fill("8");
    await button(page, "Confirm and save").click();
    await expect(heading(page, "Saved.")).toBeVisible();
    await expect(page.locator("main")).toHaveCSS("pointer-events", "auto");
    await check("saved");
  });
}

/** The first log, whose reply got lost on the way back. */
async function saveAndLoseReply(page: Page) {
  await box(page, "Squat, set 1, reps").fill("8");
  await page.getByLabel("Easy", { exact: true }).click();
  await page.route("**/log", async (route) => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await button(page, "Confirm and save").click();
  await expect(page.getByText("We could not connect.")).toBeVisible();
}
const OLD_ONE = "This workout was already saved with these numbers. What you changed later was not saved.";

test("the saved page shows what is kept, not what was changed after a lost reply", async ({ page }) => {
  await today(page);
  await didTrain(page);
  await saveAndLoseReply(page);
  await box(page, "Squat, set 1, reps").fill("12");
  await page.getByLabel("Hard", { exact: true }).click();
  await button(page, "Confirm and save").click();
  await expect(heading(page, "Saved.")).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveText(["Squat8"]);
  await expect(page.getByText("It felt: Easy")).toBeVisible();
  await expect(page.getByText(OLD_ONE)).toBeVisible();
});

test("the same log again after a lost reply says nothing about changes", async ({ page }) => {
  await today(page);
  await didTrain(page);
  await saveAndLoseReply(page);
  await button(page, "Confirm and save").click();
  await expect(heading(page, "Saved.")).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveText(["Squat8"]);
  await expect(page.getByText(OLD_ONE)).toHaveCount(0);
});

test("a second tab shows the log of the first one", async ({ page, context }) => {
  await today(page);
  await didTrain(page);
  const other = await context.newPage();
  await didTrain(other);
  await box(page, "Squat, set 1, reps").fill("8");
  await button(page, "Confirm and save").click();
  await expect(heading(page, "Saved.")).toBeVisible();
  await expect(page.getByText(OLD_ONE)).toHaveCount(0);
  await box(other, "Plank, set 1, seconds").fill("20");
  await button(other, "Confirm and save").click();
  await expect(heading(other, "Saved.")).toBeVisible();
  await expect(other.getByRole("listitem")).toHaveText(["Squat8"]);
  await expect(other.getByText(OLD_ONE)).toBeVisible();
});

for (const answer of ["nothing hurts", "a report"]) test(`after ${answer}, the page leads to the number that stopped the log`, async ({ page }) => {
  const workout = await today(page);
  await didTrain(page);
  const first = box(page, "Knee push-up, set 1, reps");
  await first.fill("8 reps");
  await box(page, "Note (optional)").fill("My knee hurts a bit");
  await button(page, "Confirm and save").click();
  const sheet = page.getByRole("dialog");
  if (answer === "nothing hurts") await sheet.getByRole("button", { name: "No, nothing hurts" }).click();
  else {
    await sheet.getByLabel("No", { exact: true }).click();
    await sheet.getByRole("button", { name: "Continue" }).click();
    await button(page, "Okay").click();
  }
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("Enter a whole number from 0 to 200, or leave it empty.")).toBeInViewport({ ratio: 1 });
  // Typing in another move does not pull the focus back.
  await box(page, "Squat, set 1, reps").pressSequentially("12");
  await expect(box(page, "Squat, set 1, reps")).toHaveValue("12");
  await first.fill("8");
  await button(page, "Confirm and save").click();
  await expect(heading(page, "Saved.")).toBeVisible();
  expect(await stateOf(page, workout)).toBe("done");
});

for (const works of [true, false]) test(`pain advice does not wait for a slow server, and the log ${works ? "is saved" : "that fails says so"} after it`, async ({ page }) => {
  const workout = await today(page);
  const sent: string[] = [];
  page.on("request", (request) => void (/\/(log|pain)$/.test(request.url()) && sent.push(request.url().split("/").at(-1)!)));
  await didTrain(page);
  await box(page, "Squat, set 1, reps").fill("8");
  await box(page, "Note (optional)").fill("My knee hurts a bit");
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let isBroken = !works;
  await page.route("**/log", async (route) => {
    await held;
    await (isBroken ? route.abort() : route.continue());
  });
  await button(page, "Confirm and save").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("No", { exact: true }).click();
  await sheet.getByRole("button", { name: "Continue" }).click();
  await expect(heading(page, "Take care of it")).toBeVisible({ timeout: 5_000 });
  await button(page, "Okay").click();
  await expect(button(page, "Saving…")).toBeInViewport();
  await expect(button(page, "Saving…")).toHaveAttribute("aria-busy", "true");
  // The report goes beside the log, which has no answer yet.
  expect(sent.toSorted()).toEqual(["log", "pain"]);
  await expect.poll(async () => (await read<ProfileView>(page, "/profile")).profile!.injuries.length).toBe(1);
  release();
  if (!works) {
    await expect(page.getByText("We could not connect.")).toBeInViewport();
    await expect(box(page, "Squat, set 1, reps")).toHaveValue("8");
    await expect(box(page, "Note (optional)")).toHaveValue("My knee hurts a bit");
    isBroken = false;
    await button(page, "Confirm and save").click();
  }
  await expect(heading(page, "Saved.")).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveText(["Squat8"]);
  await expect(page.getByText(OLD_ONE)).toHaveCount(0);
  expect(await stateOf(page, workout)).toBe("done");
  await expect.poll(async () => (await read<ProfileView>(page, "/profile")).profile!.injuries.length).toBe(1);
});
