import { randomUUID } from "node:crypto";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { DraftEntry, LogDraft } from "@/contracts/logs";
import type { SecondReading } from "@/contracts/reading";
import type { LogRequest } from "@/contracts/workouts";
import { VOICE_NOTE_TEXT } from "@/domain/notices";
import { expectColumn, expectReachable, largeText, SMALL, WINDOWS } from "./layout";
import { expect, type Page, test } from "./test";

// Chrome plays a beep as the microphone, so nobody's voice is recorded.
test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });
test.describe.configure({ timeout: 90_000 });

/** Keeps every opened microphone where the test can look at it. */
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  await context.addInitScript(() => {
    const all: MediaStream[] = [];
    Object.assign(window, { microphones: all });
    const open = navigator.mediaDevices?.getUserMedia.bind(navigator.mediaDevices);
    if (open) navigator.mediaDevices.getUserMedia = async (wanted) => {
      const stream = await open(wanted);
      all.push(stream);
      return stream;
    };
  });
});
/** How many microphones were opened, and how many are on now. */
const microphones = (page: Page) => page.evaluate(() => {
  const all = (window as unknown as { microphones: MediaStream[] }).microphones;
  return { opened: all.length, on: all.filter((one) => one.getTracks().some(({ readyState }) => readyState === "live")).length };
});

async function send<T>(page: Page, path: string, data: unknown): Promise<T> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: { origin: test.info().project.use.baseURL! } });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return (await response.text().then((text) => (text ? JSON.parse(text) : null))) as T;
}
const read = async <T>(page: Page, path: string): Promise<T> => (await page.context().request.get(`/api/v1${path}`)).json() as Promise<T>;
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const box = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const PUSH_1 = "Knee push-up, set 1, reps";
const PUSH_2 = "Knee push-up, set 2, reps";

/** Signs in as the sample beginner and opens the log of today. */
async function openLog(page: Page): Promise<WorkoutView> {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona: "sample_beginner" });
  let { next } = await read<HomeView>(page, "/home");
  if (!next!.when.startsWith("today")) {
    ({ home: { next } } = await send<{ home: HomeView }>(page, `/workouts/${next!.id}/decision`, { action: "move", to: { inMinutes: 5 } }));
  }
  await page.goto("/app/home");
  await page.getByRole("link", { name: "I did train" }).click();
  await expect(page.getByRole("heading", { name: "How did it go?" })).toBeVisible();
  return read(page, `/workouts/${next!.id}`);
}
const reps = (exerciseId: string | null, numbers: (number | null)[], more: Partial<DraftEntry> = {}): DraftEntry =>
  ({ exerciseId, said: "some move", check: false, sets: numbers.map((n) => ({ reps: n, holdSeconds: null, weightKg: null, check: n === null })), ...more });

/** Answers every voice note with this draft, but not before `go` is called. */
async function answerWith(page: Page, draft: Partial<LogDraft>, { waits = false } = {}) {
  let go = () => {};
  const gate = waits ? new Promise<void>((resolve) => (go = resolve)) : Promise.resolve();
  await page.route("**/logs/parse?*", async (route) => {
    await gate;
    await route.fulfill({ json: { heard: "some words", entries: [], felt: null, note: "", painGuess: null, ...draft } satisfies LogDraft }).catch(() => {});
  });
  return () => go();
}
async function record(page: Page) {
  await button(page, "Say what you did").click();
  await expect(page.getByRole("timer")).toBeVisible();
  await button(page, "Stop").click();
}
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/voice-${name}-${page.viewportSize()!.width}.png`, fullPage: true });
}

test("spoken sets fill the log and are saved as spoken, through the real route", async ({ page }) => {
  const workout = await openLog(page);
  const note = page.getByRole("region", { name: "Voice note" });
  await expect(note.getByText(VOICE_NOTE_TEXT)).toBeVisible();
  expect(await microphones(page)).toEqual({ opened: 0, on: 0 });

  const parsed = page.waitForRequest("**/logs/parse?*");
  await button(page, "Say what you did").click();
  await expect(page.getByRole("timer")).toHaveText(/0:0\d of 0:30/);
  expect(await microphones(page)).toEqual({ opened: 1, on: 1 });
  await shot(page, "recording");
  await button(page, "Stop").click();
  const request = await parsed;
  expect(request.headers()["content-type"]).toBe("audio/webm");
  await expect(box(page, PUSH_1)).toHaveValue("10");
  expect(await microphones(page)).toEqual({ opened: 1, on: 0 });
  await expect(box(page, PUSH_2)).toHaveValue("8");
  await expect(box(page, PUSH_1)).toHaveAccessibleDescription("Heard");
  await expect(page.getByLabel("Hard", { exact: true })).toBeChecked();
  await expect(page.getByText(/^You said: “Push-ups/)).toBeVisible();
  await shot(page, "filled");
  expect((await read<WorkoutView>(page, `/workouts/${workout.id}`)).state).not.toBe("done");

  const logged = page.waitForRequest("**/log");
  await button(page, "Confirm and save").click();
  const body = (await logged).postDataJSON() as LogRequest;
  expect(body).toMatchObject({ source: "voice", felt: "hard" });
  expect(body.entries[0]).toMatchObject({ exerciseId: "push_up", sets: [{ reps: 10 }, { reps: 8 }] });
  await expect(page.getByRole("heading", { name: "Saved." })).toBeVisible();
});

test("unsure numbers are marked in words, and typing answers the question", async ({ page }) => {
  await openLog(page);
  await answerWith(page, { entries: [reps("push_up", [60, null], { check: true })] });
  await record(page);
  await expect(box(page, PUSH_1)).toHaveAccessibleDescription("Heard. Is this right?");
  await expect(box(page, PUSH_2)).toHaveAccessibleDescription("Not clear. Type the number.");
  await shot(page, "unsure");
  await box(page, PUSH_1).fill("6");
  await expect(box(page, PUSH_1)).toHaveAccessibleDescription("");
});

test("a late answer does not replace what was typed meanwhile, and asks", async ({ page }) => {
  await openLog(page);
  const go = await answerWith(page, { entries: [reps("push_up", [12, 9])], note: "Warm day" }, { waits: true });
  await record(page);
  await expect(button(page, "Writing that down…")).toBeVisible();
  await box(page, PUSH_1).fill("7");
  await box(page, "Note (optional)").fill("Slept badly");
  go();
  await expect(box(page, PUSH_2)).toHaveValue("9");
  await expect(box(page, PUSH_1)).toHaveValue("7");
  await expect(box(page, "Note (optional)")).toHaveValue("Slept badly\nWarm day");
  await expect(page.getByText("Entered: 7 reps. You said: 12 reps.")).toBeVisible();
  await shot(page, "choice");
  await button(page, "Use 12 reps").click();
  await expect(box(page, PUSH_1)).toHaveValue("12");
  await expect(button(page, "Keep 7 reps")).toHaveCount(0);

  await box(page, PUSH_1).fill("7");
  await record(page);
  await button(page, "Keep 7 reps").click();
  await expect(box(page, PUSH_1)).toHaveValue("7");
  await expect(button(page, "Use 12 reps")).toHaveCount(0);
});

test("Confirm looks different for the moment in which it ignores a tap", async ({ page }) => {
  await openLog(page);
  await answerWith(page, { entries: [reps("push_up", [10])] });
  const confirm = button(page, "Confirm and save");
  const looks = () => confirm.evaluate((one) => [one.getAttribute("aria-disabled"), getComputedStyle(one).opacity]);
  // It also ignores taps for a moment after the page has opened.
  await expect.poll(looks).toEqual([null, "1"]);
  // Looks at every change, because it lasts for 0.6 seconds only.
  await confirm.evaluate((one) => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => one.ariaDisabled === "true" && seen.push(getComputedStyle(one).opacity)).observe(one, { attributes: true });
  });
  await record(page);
  await expect(box(page, PUSH_1)).toHaveValue("10");
  await expect.poll(looks).toEqual([null, "1"]);
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen.length).toBeGreaterThan(0);
  expect(new Set(seen)).toEqual(new Set(["0.7"]));
});

test("a second note with another number asks, and replaces nothing", async ({ page }) => {
  await openLog(page);
  await answerWith(page, { entries: [reps("push_up", [10, 9])] });
  await record(page);
  await expect(box(page, PUSH_2)).toHaveValue("9");
  await answerWith(page, { entries: [reps("push_up", [12])] });
  await record(page);
  await expect(page.getByText("We heard 10 reps, and also 12 reps. Which is right?")).toBeVisible();
  await expect(box(page, PUSH_1)).toHaveValue("10");
  await expect(box(page, PUSH_2)).toHaveValue("9");
  await shot(page, "second-note");
  await button(page, "Use 12 reps").click();
  await expect(box(page, PUSH_1)).toHaveValue("12");
  await expect(button(page, "Keep 10 reps")).toHaveCount(0);
});

test("an unknown move stops the log until it is chosen or removed", async ({ page }) => {
  await openLog(page);
  const sent: string[] = [];
  page.on("request", (request) => void (request.url().endsWith("/log") && sent.push(request.postData() ?? "")));
  await answerWith(page, { entries: [reps("push_up", [10]), reps(null, [11], { said: "windmill" }), reps(null, [5], { said: "swing" })] });
  await record(page);
  const [one, two] = [page.getByRole("region", { name: "Heard: windmill" }), page.getByRole("region", { name: "Heard: swing" })];
  await expect(one).toContainText("11 reps");
  await button(page, "Confirm and save").click();
  await expect(one.getByRole("alert")).toHaveText("Choose the move, or remove it.");
  await expect(one.getByLabel("Which move was it?")).toBeFocused();
  await shot(page, "unknown");
  expect(sent).toEqual([]);
  await two.getByRole("button", { name: "Remove" }).click();
  await expect(two).toHaveCount(0);
  await one.getByLabel("Which move was it?").selectOption({ label: "Goblet squat" });
  await expect(one).toHaveCount(0);
  await expect(box(page, "Goblet squat, set 1, reps")).toHaveValue("11");
  await button(page, "Confirm and save").click();
  await expect(page.getByRole("heading", { name: "Saved." })).toBeVisible();
  expect((JSON.parse(sent[0]!) as LogRequest).entries.map(({ exerciseId }) => exerciseId)).toEqual(["push_up", "goblet_squat"]);
});

for (const urgent of [false, true]) {
  test(`${urgent ? "urgent " : ""}pain words open the question at once, before Confirm`, async ({ page }) => {
    await openLog(page);
    await answerWith(page, { entries: [reps("push_up", [10])], note: "pain", painGuess: { area: urgent ? null : "knee", urgent } });
    await record(page);
    const sheet = page.getByRole("dialog", { name: "Did something hurt?" });
    await expect(sheet).toBeVisible();
    await shot(page, `pain-${urgent}`);
    await sheet.getByRole("button", { name: "No, nothing hurts" }).click();
    await expect(sheet).toBeHidden();
    await expect(box(page, PUSH_1)).toHaveValue("10");
  });
}

test("spoken pain in other words asks by itself, and holds up nothing", async ({ page }) => {
  await openLog(page);
  const asked: string[] = [];
  let answer = () => {};
  const gate = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/notes/pain", async (route) => {
    asked.push((route.request().postDataJSON() as { note: string }).note);
    await gate;
    await route.fulfill({ json: { ask: true } }).catch(() => {});
  });
  await answerWith(page, { heard: "ten push-ups and then my leg went", entries: [reps("push_up", [10])] });
  await record(page);
  // The numbers are there before the answer is.
  await expect(box(page, PUSH_1)).toHaveValue("10");
  const sheet = page.getByRole("dialog", { name: "Did something hurt?" });
  await expect(sheet).toBeHidden();
  answer();
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "No, nothing hurts" }).click();
  await expect(sheet).toBeHidden();
  await button(page, "Confirm and save").click();
  await expect(page.getByRole("heading", { name: "Saved." })).toBeVisible();
  expect(asked).toEqual(["ten push-ups and then my leg went"]);
});

test("an answer that was given counts for all that was said, also when the check of the first words fails late", async ({ page }) => {
  await openLog(page);
  let fail = () => {};
  const gate = new Promise<void>((resolve) => (fail = resolve));
  await page.route("**/notes/pain", async (route) => {
    await gate;
    await route.fulfill({ status: 500, body: "no" }).catch(() => {});
  });
  await answerWith(page, { heard: "ten push-ups", entries: [reps("push_up", [10])] });
  await record(page);
  await expect(box(page, PUSH_1)).toHaveValue("10");
  await button(page, "Something hurts").click();
  const sheet = page.getByRole("dialog", { name: "Something hurts" });
  await sheet.getByLabel("Knee", { exact: true }).click();
  await sheet.getByLabel("No", { exact: true }).click();
  await sheet.getByRole("button", { name: "Continue" }).click();
  await button(page, "Okay").click();
  fail();
  await page.waitForTimeout(500);
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("Confirm waits for what was said, and saves only what was seen", async ({ page }) => {
  await openLog(page);
  const sent: string[] = [];
  page.on("request", (request) => void (request.url().endsWith("/log") && sent.push(request.postData() ?? "")));
  const go = await answerWith(page, { entries: [reps("push_up", [12, 9])], painGuess: { area: null, urgent: true } }, { waits: true });
  await box(page, "Squat, set 1, reps").fill("7");
  await button(page, "Say what you did").click();
  await expect(page.getByRole("timer")).toBeVisible();
  await button(page, "Confirm and save").click();
  await expect(page.getByText("We are still listening. Tap Stop first, then check your numbers.")).toBeVisible();
  expect(await microphones(page)).toEqual({ opened: 1, on: 1 });
  await button(page, "Stop").click();
  await expect(page.getByText("One moment. We are still writing down what you said.")).toBeVisible();
  await button(page, "Confirm and save").click();
  await shot(page, "early");
  go();
  await expect(page.getByRole("dialog", { name: "Did something hurt?" })).toBeVisible();
  await button(page, "No, nothing hurts").click();
  await expect(page.getByText("Check your numbers, then confirm.")).toBeVisible();
  await expect(box(page, PUSH_2)).toHaveValue("9");
  expect(sent).toEqual([]);
  await page.waitForTimeout(700);
  await button(page, "Confirm and save").click();
  await expect(page.getByRole("heading", { name: "Saved." })).toBeVisible();
  expect((JSON.parse(sent[0]!) as LogRequest).entries.map(({ exerciseId }) => exerciseId)).toEqual(["push_up", "squat"]);
});

test("a tap in the moment the numbers arrive does not save them unseen", async ({ page }) => {
  await openLog(page);
  let logs = 0;
  page.on("request", (request) => void (request.url().endsWith("/log") && logs++));
  await answerWith(page, { entries: [reps("push_up", [12])] });
  await page.evaluate(() => {
    // Taps as soon as the first number is in the page.
    new MutationObserver((_, watcher) => {
      if (!document.body.innerText.includes("You said:")) return;
      watcher.disconnect();
      document.querySelector<HTMLButtonElement>("[type=submit]")!.click();
    }).observe(document.body, { childList: true, subtree: true });
  });
  await record(page);
  await expect(box(page, PUSH_1)).toHaveValue("12");
  await page.waitForTimeout(700);
  expect(logs).toBe(0);
  await button(page, "Confirm and save").click();
  await expect(page.getByRole("heading", { name: "Saved." })).toBeVisible();
});

test("after a note that failed, Confirm works again", async ({ page }) => {
  await openLog(page);
  await box(page, PUSH_1).fill("7");
  let fail = () => {};
  const gate = new Promise<void>((resolve) => (fail = resolve));
  await page.route("**/logs/parse?*", async (route) => {
    await gate;
    await route.abort();
  });
  await record(page);
  await button(page, "Confirm and save").click();
  await expect(page.getByText("One moment.")).toBeVisible();
  fail();
  await expect(page.getByText("Voice logging is not available right now. Type your numbers.")).toBeVisible();
  await page.waitForTimeout(700);
  await button(page, "Confirm and save").click();
  await expect(page.getByRole("heading", { name: "Saved." })).toBeVisible();
});

for (const when of ["speaking", "writing"]) {
  test(`pain reported while ${when} drops the note, and the log says so`, async ({ page }) => {
    await openLog(page);
    await answerWith(page, { entries: [reps("push_up", [12])] }, { waits: true });
    await button(page, "Say what you did").click();
    await expect(page.getByRole("timer")).toBeVisible();
    if (when === "writing") await button(page, "Stop").click();
    await button(page, "Something hurts").click();
    const sheet = page.getByRole("dialog", { name: "Something hurts" });
    await sheet.getByLabel("Knee", { exact: true }).click();
    await sheet.getByLabel("No", { exact: true }).click();
    await sheet.getByRole("button", { name: "Continue" }).click();
    await button(page, "Okay").click();
    const unused = page.getByText("We did not use your last recording. Say it again, or type it.");
    await expect(unused).toBeVisible();
    await expect(box(page, PUSH_1)).toHaveValue("");
    await shot(page, `unused-${when}`);
    await button(page, "Say what you did").click();
    await expect(page.getByRole("timer")).toBeVisible();
    await expect(unused).toHaveCount(0);
  });
}

test("the microphone goes off after 30 seconds, and the note is sent", async ({ page }) => {
  await openLog(page);
  await page.clock.install();
  await answerWith(page, { entries: [reps("push_up", [10])] });
  await button(page, "Say what you did").click();
  await expect(page.getByRole("timer")).toBeVisible();
  await page.clock.fastForward(31_000);
  await expect(box(page, PUSH_1)).toHaveValue("10");
  expect(await microphones(page)).toEqual({ opened: 1, on: 0 });
});

test("a sheet, a hidden page and leaving turn the microphone off, and nothing is sent", async ({ page }) => {
  await openLog(page);
  const sent: string[] = [];
  page.on("request", (request) => void (request.url().includes("/logs/parse") && sent.push(request.url())));
  const start = async (opened: number) => {
    await button(page, "Say what you did").click();
    await expect(page.getByRole("timer")).toBeVisible();
    expect(await microphones(page)).toEqual({ opened, on: 1 });
  };
  await start(1);
  await button(page, "Something hurts").click();
  await expect.poll(() => microphones(page)).toEqual({ opened: 1, on: 0 });
  await page.keyboard.press("Escape");
  await start(2);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });
  await expect.poll(() => microphones(page)).toEqual({ opened: 2, on: 0 });
  await start(3);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(() => microphones(page)).toEqual({ opened: 3, on: 0 });
  await expect(button(page, "Say what you did")).toBeVisible();
  expect(sent).toEqual([]);
});

test("without a microphone or a recorder the log is typed", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });
  await openLog(page);
  await button(page, "Say what you did").click();
  await expect(page.getByText("Microphone is off. Type your numbers instead.")).toBeVisible();
  await box(page, PUSH_1).fill("7");
  await page.addInitScript(() => Reflect.deleteProperty(window, "MediaRecorder"));
  await page.reload();
  await button(page, "Say what you did").click();
  await expect(page.getByText("This browser cannot record. Type your numbers instead.")).toBeVisible();
  await box(page, PUSH_1).fill("7");
  const logged = page.waitForRequest("**/log");
  await button(page, "Confirm and save").click();
  expect((await logged).postDataJSON()).toMatchObject({ source: "typed" });
});

test("a failure, silence and an unreadable answer leave the typed numbers alone", async ({ page }) => {
  await openLog(page);
  await box(page, PUSH_1).fill("7");
  await page.route("**/logs/parse?*", (route) => route.abort());
  await record(page);
  await expect(page.getByText("Voice logging is not available right now. Type your numbers.")).toBeVisible();
  await page.unroute("**/logs/parse?*");
  await answerWith(page, { heard: "", problem: "empty" });
  await record(page);
  await expect(page.getByText("I did not catch that. Try again, or type it.")).toBeVisible();
  await page.unroute("**/logs/parse?*");
  await answerWith(page, { heard: "many words", note: "many words", problem: "unreadable" });
  await record(page);
  await expect(page.getByText("We could not find the numbers in that.")).toBeVisible();
  await expect(box(page, "Note (optional)")).toHaveValue("many words");
  await expect(box(page, PUSH_1)).toHaveValue("7");
});

/** Answers the careful second reading, but not before `go` is called. */
async function rereadWith(page: Page, moves: [string, number[]][], more: Partial<SecondReading> = {}) {
  let go = () => {};
  const gate = new Promise<void>((resolve) => (go = resolve));
  await page.route("**/logs/reread", async (route) => {
    await gate;
    const reading: SecondReading = {
      felt: null, pain: null, ...more,
      moves: moves.map(([exerciseId, all]) => ({ exerciseId, said: "x", sets: all.map((n) => ({ reps: n, holdSeconds: null, weightKg: null })) })),
    };
    await route.fulfill({ json: reading }).catch(() => {});
  });
  return () => go();
}

test("a second reading marks what it heard differently, and leaves alone what was typed", async ({ page }) => {
  await openLog(page);
  await answerWith(page, { entries: [reps("push_up", [10, 8]), reps("squat", [12, 12])], felt: "easy" });
  const go = await rereadWith(page, [["push_up", [9, 7]], ["squat", [12, 12]]], { felt: "hard" });
  const asked = page.waitForRequest("**/logs/reread");
  await record(page);
  expect((await asked).postDataJSON()).toMatchObject({ note: "some words" });
  await expect(box(page, PUSH_1)).toHaveValue("10");
  await box(page, PUSH_1).fill("11");
  go();
  await expect(page.getByText("We heard 8 reps, and also 7 reps. Which is right?")).toBeVisible();
  await expect(page.getByText(/could also be “Hard”/)).toBeVisible();
  await expect(box(page, PUSH_1)).toHaveValue("11");
  await expect(box(page, PUSH_2)).toHaveValue("8");
  await expect(box(page, PUSH_2)).toHaveAccessibleDescription("Heard. Is this right?");
  await expect(page.getByRole("button", { name: /^Use / })).toHaveCount(1);
  await shot(page, "second-look");
  await page.setViewportSize(SMALL[0]!);
  await expectReachable(page, "second look");
  await button(page, "Use 7 reps").click();
  await expect(box(page, PUSH_2)).toHaveValue("7");
});

test("nobody waits for the second reading, and after Confirm it comes too late", async ({ page }) => {
  await openLog(page);
  await answerWith(page, { entries: [reps("push_up", [10, 8])] });
  const go = await rereadWith(page, [["push_up", [99, 99]]]);
  await record(page);
  await expect(box(page, PUSH_2)).toHaveValue("8");
  const logged = page.waitForRequest("**/log");
  await button(page, "Confirm and save").click();
  go();
  expect(((await logged).postDataJSON() as LogRequest).entries[0]!.sets).toEqual([{ reps: 10 }, { reps: 8 }]);
  await expect(page.getByRole("heading", { name: "Saved." })).toBeVisible();
});

test("the sets of a typed note go into the boxes as questions", async ({ page }) => {
  await openLog(page);
  const go = await rereadWith(page, [["push_up", [9, 7]]]);
  const fill = button(page, "Fill in the sets from this note");
  await box(page, "Note (optional)").fill("Slept badly");
  await expect(fill).toHaveCount(0);
  await box(page, "Note (optional)").fill("push-ups nine and seven");
  await fill.click();
  go();
  await expect(box(page, PUSH_1)).toHaveValue("9");
  await expect(box(page, PUSH_1)).toHaveAccessibleDescription("Heard. Is this right?");
  await expect(page.getByText("Filled in. Check the marked numbers.")).toBeVisible();
  await shot(page, "typed-note");
});

test("everything can be reached in small and wide windows, and with large text", async ({ page }) => {
  await openLog(page);
  await box(page, PUSH_1).fill("7");
  await answerWith(page, { entries: [reps("push_up", [12, null]), reps(null, [11], { said: "windmill" })], felt: "hard" });
  await record(page);
  await expect(button(page, "Use 12 reps")).toBeVisible();
  for (const size of [...SMALL, ...WINDOWS]) {
    await page.setViewportSize(size);
    await expectReachable(page, `${size.width}`);
    await expectColumn(page, `${size.width}`);
  }
  await page.setViewportSize(SMALL[0]!);
  await largeText(page);
  await expectReachable(page, "200% text");
  await shot(page, "large");
});

test("the test page shows what was heard beside the draft", async ({ page }) => {
  await openLog(page);
  await page.goto("/app/lab");
  await page.getByRole("link", { name: /T7|voice note/i }).click();
  await expect(page.getByText(VOICE_NOTE_TEXT)).toBeVisible();
  await record(page);
  await expect(page.locator("pre").filter({ hasText: "Push-ups" }).first()).toBeVisible();
  await expect(page.locator("pre").filter({ hasText: '"exerciseId": "push_up"' })).toBeVisible();
  await shot(page, "lab");
});
