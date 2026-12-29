import { randomUUID } from "node:crypto";
import { expect, type Page, stayWithTheLog, test } from "./test";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { ProfileView } from "@/contracts/profile";
import { expectColumn, expectReachable, largeText, SMALL, WINDOWS } from "./layout";

test.describe.configure({ timeout: 60_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

const origin = () => ({ origin: test.info().project.use.baseURL! });
async function send<T>(page: Page, path: string, data: unknown): Promise<T> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: origin() });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return (await response.text().then((text) => (text ? JSON.parse(text) : null))) as T;
}
const read = async <T>(page: Page, path: string): Promise<T> => (await page.context().request.get(`/api/v1${path}`)).json() as Promise<T>;

/** Signs in and gives the workout of today. */
async function today(page: Page, persona = "sample_beginner"): Promise<WorkoutView> {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona });
  let { next } = await read<HomeView>(page, "/home");
  // Late in the evening the sample person's workout is already tomorrow's, and cannot be started yet.
  if (!next!.when.startsWith("today")) {
    ({ home: { next } } = await send<{ home: HomeView }>(page, `/workouts/${next!.id}/decision`, { action: "move", to: { inMinutes: 5 } }));
  }
  return read(page, `/workouts/${next!.id}`);
}
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });

async function open(page: Page, workout: WorkoutView) {
  await page.goto("/app/home");
  await page.getByRole("link", { name: "Start workout" }).click();
  await expect(heading(page, workout.items[0].name)).toBeVisible();
}
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/workout-${name}-${page.viewportSize()!.width}.png` });
}
const stateOf = async (page: Page, { id }: WorkoutView) => (await read<WorkoutView>(page, `/workouts/${id}`)).state;

test("a whole workout, move by move, to its end", async ({ page }) => {
  await page.clock.install();
  const workout = await today(page);
  await open(page, workout);
  await expect.poll(() => stateOf(page, workout)).toBe("in_progress");
  await button(page, "Show in English").click();
  await expect(page.getByText("3 of 10 push-ups were not deep enough.")).toBeVisible();
  await expect(page.getByText("Form check with the camera is coming soon.")).toBeVisible();
  await shot(page, "move");

  await stayWithTheLog(page);
  for (const [index, move] of workout.items.entries()) {
    await expect(heading(page, move.name)).toBeVisible();
    await expect(page.getByText(`Move ${index + 1} of ${workout.items.length}`)).toBeVisible();
    for (let set = 1; set <= move.sets; set++) {
      if (move.holdSeconds === undefined) await button(page, `Set ${set} done`).click();
      else {
        for (const start of move.eachSide ? ["Start hold", "Other side"] : ["Start hold"]) {
          await button(page, start).click();
          await expect(heading(page, "Get ready")).toBeVisible();
          await page.clock.runFor(3_500);
          await expect(heading(page, `Hold ${move.name}`)).toBeVisible();
          await shot(page, "hold");
          await page.clock.runFor(move.holdSeconds * 1000);
        }
      }
      if (set === move.sets) continue;
      await expect(heading(page, "Rest")).toBeVisible();
      await expect(button(page, "Something hurts")).toBeVisible();
      if (set === 1) {
        await shot(page, "rest");
        await page.clock.runFor(workout.restSeconds * 1000 + 500);
      } else await button(page, "Skip rest").click();
      await expect(heading(page, move.name)).toBeVisible();
    }
  }
  await expect(heading(page, "How did it go?")).toBeVisible();
  await expect(page.getByLabel("Knee push-up, set 2, reps")).toHaveValue("10");
  // Every set is on the server, once, and the workout is not done before the log is confirmed.
  const planned = workout.items.flatMap(({ exerciseId, sets }) => Array.from({ length: sets }, () => exerciseId));
  await expect.poll(async () => (await read<WorkoutView>(page, `/workouts/${workout.id}`)).sets.map(({ exerciseId }) => exerciseId)).toEqual(planned);
  expect(await stateOf(page, workout)).toBe("in_progress");
});

/** The sample person with another language, and the same workout. */
async function speak(page: Page, code: string): Promise<WorkoutView> {
  const { id } = await today(page);
  const { profile } = await read<ProfileView>(page, "/profile");
  const reply = await page.context().request.put("/api/v1/profile", { data: { ...profile, language: { code, mix: false } }, headers: origin() });
  expect(reply.ok(), await reply.text()).toBe(true);
  return read(page, `/workouts/${id}`);
}

test("the steps are in the language of the person, and in English with one tap", async ({ page }) => {
  const workout = await today(page);
  await open(page, workout);
  const [first, second] = workout.items;
  const steps = page.locator("main ol");
  await expect(steps).toHaveAttribute("lang", "ta");
  await expect(steps.locator("li")).toHaveText(first.own!.steps);
  await expect(page.getByText(`${workout.focus!.own!.point}.`)).toBeVisible();
  await expect(page.getByText("No speaker has checked it yet.")).toBeVisible();
  await shot(page, "own-language");
  await button(page, "Show in English").click();
  await expect(steps).not.toHaveAttribute("lang");
  await expect(steps.locator("li")).toHaveText(first.steps);
  await expect(page.getByText(`${workout.focus!.point}.`)).toBeVisible();
  // The choice stays for the next move.
  await button(page, "Skip this move").click();
  await expect(heading(page, second.name)).toBeVisible();
  await expect(steps.locator("li")).toHaveText(second.steps);
  await button(page, "Show in Tamil").click();
  await expect(steps.locator("li")).toHaveText(second.own!.steps);
});

test("the steps are translated during the workout for a language that has no prepared texts", async ({ page }) => {
  const workout = await speak(page, "bn");
  await open(page, workout);
  const [first, second] = workout.items;
  const steps = page.locator("main ol");
  await expect(steps.locator("li")).toHaveText(first.steps);
  // No translation: the English steps stay.
  await button(page, "Show in Bengali").click();
  await expect(page.getByText("No good translation into Bengali now. Please follow the English steps.")).toBeVisible();
  await expect(steps.locator("li")).toHaveText(first.steps);
  const own = { steps: ["সোজা হয়ে দাঁড়ান।", "ধীরে বসুন।"], cue: "পিঠ সোজা রাখুন।" };
  await page.route("**/api/v1/workouts/*/steps", (route) => route.fulfill({ json: { own } }));
  await button(page, "Show in Bengali").click();
  await expect(steps.locator("li")).toHaveText(own.steps);
  await expect(steps).toHaveAttribute("lang", "bn");
  await expect(page.getByText("No speaker has checked it yet.")).toBeVisible();
  await button(page, "Show in English").click();
  await expect(steps.locator("li")).toHaveText(first.steps);
  await button(page, "Skip this move").click();
  await expect(steps.locator("li")).toHaveText(second.steps);
  await expect(button(page, "Show in Bengali")).toBeVisible();
});

for (const code of ["ta", "hi", "te", "kn", "ml"]) {
  test(`every move fits in ${code}, on small phones and with large text`, async ({ page }) => {
    const workout = await speak(page, code);
    for (const type of ["calisthenics", "yoga", "resistance"] as const) {
      const { items } = type === workout.type ? workout : await send<WorkoutView>(page, `/workouts/${workout.id}/type`, { type });
      await page.goto("/app/live?start=1");
      for (const [index, move] of items.entries()) {
        await expect(heading(page, move.name)).toBeVisible();
        await expect(page.locator("main ol")).toHaveAttribute("lang", code);
        await page.setViewportSize(SMALL[0]!);
        await expectReachable(page, `${code} ${move.name}`);
        if (index === 0) await shot(page, `${code}-${type}`);
        const large = await largeText(page);
        await expectReachable(page, `${code} ${move.name}, 200% text`);
        if (index === 0) await shot(page, `${code}-${type}-large`);
        await large.evaluate((style) => (style as unknown as { remove(): void }).remove());
        // On its side, the longer steps must not push the main button out of view.
        await page.setViewportSize({ width: 740, height: 360 });
        for (const part of [0, 0.5, 1]) {
          await page.locator("main").evaluate((main, at) => main.scrollTo(0, main.scrollHeight * at), part);
          await expect(button(page, /^Set 1 done$|^Start hold$/), `${code} ${move.name} at ${part}`).toBeInViewport({ ratio: 1 });
        }
        await page.locator("main").evaluate((main) => main.scrollTo(0, 0));
        await expectReachable(page, `${code} ${move.name}, 740 x 360`);
        if (index === 0) await shot(page, `${code}-${type}-wide`);
        await page.setViewportSize(SMALL[0]!);
        if (index < items.length - 1) await button(page, "Skip this move").click();
      }
      await page.evaluate(() => localStorage.clear());
    }
  });
}

test("a reload keeps the sets and the rest", async ({ page }) => {
  const workout = await today(page);
  await open(page, workout);
  const reps = page.getByLabel("Reps done", { exact: true });
  await reps.fill("lots");
  await button(page, "Set 1 done").click();
  await expect(page.getByText("Enter a whole number from 0 to 200.")).toBeVisible();
  await reps.fill("7");
  await button(page, "Set 1 done").click();
  await expect(heading(page, "Rest")).toBeVisible();
  await page.reload();
  await expect(heading(page, "Rest")).toBeVisible();
  expect(Number(await page.getByRole("timer").textContent())).toBeLessThanOrEqual(workout.restSeconds);
  await button(page, "Skip rest").click();
  await expect(button(page, "Set 2 done")).toBeVisible();
  const saved = await page.evaluate((id) => localStorage.getItem(`maaya.workout.${id}`), workout.id);
  expect(JSON.parse(saved!).done.push_up).toEqual([{ reps: 7, variant: "knee", key: expect.any(String), at: expect.any(Number) }]);
});

test("finishing early can be taken back, and home offers to continue", async ({ page }) => {
  const workout = await today(page);
  await open(page, workout);
  const address = page.url();
  await button(page, "Finish").click();
  await expect(heading(page, "No sets yet")).toBeVisible();
  await button(page, "Back to the workout").click();
  await expect(heading(page, workout.items[0].name)).toBeVisible();
  expect(page.url()).toBe(address);
  await expect.poll(() => stateOf(page, workout)).toBe("in_progress");
  await page.goto("/app/home");
  await expect(page.getByRole("link", { name: "Go on" })).toBeVisible();
  // Without "start" the page finds the running workout by itself.
  await page.goto("/app/live");
  await expect(heading(page, workout.items[0].name)).toBeVisible();
});

test("the workout of a later day cannot be started", async ({ page }) => {
  const { id } = await today(page);
  await send(page, `/workouts/${id}/decision`, { action: "skip" });
  await page.goto("/app/home");
  await expect(heading(page, /./)).toBeVisible();
  await expect(page.getByRole("link", { name: "Start workout" })).toHaveCount(0);
  await page.goto("/app/live?start=1");
  await expect(heading(page, "No call right now")).toBeVisible();
  await expect(button(page, "Start workout")).toHaveCount(0);
});

test("a skipped move can be taken up again", async ({ page }) => {
  const workout = await today(page);
  await open(page, workout);
  await button(page, "Skip this move").click();
  await expect(heading(page, workout.items[1].name)).toBeVisible();
  await button(page, `Back to ${workout.items[0].name}`).click();
  await expect(heading(page, workout.items[0].name)).toBeVisible();
});

test("the type can change only before the first set", async ({ page }) => {
  const workout = await today(page);
  await open(page, workout);
  await button(page, "Change type").click();
  await shot(page, "type");
  await button(page, "Yoga").click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const yoga = await read<WorkoutView>(page, `/workouts/${workout.id}`);
  expect(yoga.type).toBe("yoga");
  await expect(heading(page, yoga.items[0].name)).toBeVisible();
  await button(page, "Skip this move").click();
  await expect(button(page, "Change type")).toBeHidden();
});

test("resistance without anything to lift becomes strength, and the sheet says why", async ({ page }) => {
  await today(page);
  const { profile } = await read<ProfileView>(page, "/profile");
  const reply = await page.context().request.put("/api/v1/profile", { data: { ...profile, equipment: [], loadKg: undefined }, headers: origin() });
  expect(reply.ok(), await reply.text()).toBe(true);
  const workout = await read<WorkoutView>(page, `/workouts/${(await read<HomeView>(page, "/home")).next!.id}`);
  await send(page, `/workouts/${workout.id}/type`, { type: "yoga" });
  await open(page, await read<WorkoutView>(page, `/workouts/${workout.id}`));
  await button(page, "Change type").click();
  await button(page, "Weights").click();
  await expect(page.getByText("You told us you have none, so this is body strength.")).toBeVisible();
  await expect(button(page, "Body strength (now)")).toBeDisabled();
});

test("pain takes out that move only, and the others stay", async ({ page }) => {
  const workout = await today(page);
  await open(page, workout);
  await button(page, "Something hurts").click();
  await page.getByLabel("Wrist", { exact: true }).click();
  await page.getByLabel("No", { exact: true }).click();
  await button(page, "Continue").click();
  await expect(heading(page, "Take care of it")).toBeVisible();
  // The server's shorter list arrives while the advice is on the screen.
  await page.waitForTimeout(1_000);
  const { items } = await read<WorkoutView>(page, `/workouts/${workout.id}`);
  const left = items.filter(({ exerciseId }) => exerciseId !== workout.items[0].exerciseId);
  await button(page, "Continue without that move").click();
  await expect(heading(page, left[0].name)).toBeVisible();
});

test("stopping for pain before the first set logs nothing", async ({ page }) => {
  const workout = await today(page);
  await open(page, workout);
  await button(page, "Something hurts").click();
  await page.getByLabel("Knee", { exact: true }).click();
  await page.getByLabel("No", { exact: true }).click();
  await button(page, "Continue").click();
  await button(page, "Stop for today").click();
  await expect(heading(page, "Stopped for today")).toBeVisible();
  await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
});

test("an urgent report stops the workout, also without a connection", async ({ page, context }) => {
  const workout = await today(page);
  await open(page, workout);
  await expect.poll(() => stateOf(page, workout)).toBe("in_progress");
  await context.setOffline(true);
  await button(page, "Something hurts").click();
  await page.getByLabel("Yes", { exact: true }).click();
  await button(page, "Continue").click();
  await expect(heading(page, "Get help now")).toBeVisible();
  await expect(page.getByRole("link", { name: "Call 112" })).toBeVisible();
  await button(page, "Close").click();
  await expect(heading(page, "Workout stopped")).toBeVisible();
  await context.setOffline(false);
  await expect.poll(() => stateOf(page, workout), { timeout: 15_000 }).toBe("skipped");
});

test("an urgent report in another tab closes this one", async ({ page }) => {
  const workout = await today(page);
  await open(page, workout);
  await button(page, "Set 1 done").click();
  await send(page, "/pain", { area: "other", urgent: true, source: "set" });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(heading(page, "Workout stopped")).toBeVisible();
});

test("the screen stays awake, and may sleep again after the workout", async ({ page }) => {
  await page.addInitScript(() => {
    const awake = { on: 0 };
    Object.assign(window, { awake });
    Object.defineProperty(navigator, "wakeLock", { value: { request: async () => {
      awake.on++;
      const lock = new EventTarget();
      return Object.assign(lock, { released: false, release: async () => void awake.on-- });
    } } });
  });
  const on = () => page.evaluate(() => (window as unknown as { awake: { on: number } }).awake.on);
  const workout = await today(page);
  await open(page, workout);
  await expect.poll(on).toBe(1);
  await send(page, "/pain", { area: "other", urgent: true, source: "set" });
  // Not `visibilitychange`: a page that was never hidden still has its lock.
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(heading(page, "Workout stopped")).toBeVisible();
  await expect.poll(on).toBe(0);
});

test("form check is off for a regular, said once, and the rest is longer", async ({ page }) => {
  const workout = await today(page, "not_a_beginner");
  await open(page, workout);
  const off = page.getByText("Form check is built for beginners, so it is off for you.");
  await expect(off).toBeVisible();
  await button(page, "Skip this move").click();
  await expect(heading(page, workout.items[1].name)).toBeVisible();
  await expect(off).toBeHidden();
  expect(workout.restSeconds).toBe(90);
});

test("the main controls can be hit from a distance, and nothing is wider than the phone", async ({ page }) => {
  const workout = await today(page);
  await open(page, workout);
  // Large enough to hit from a step away, and small enough that the steps of the move stay in sight.
  expect((await button(page, "Set 1 done").boundingBox())!.height).toBeGreaterThanOrEqual(72);
  for (const name of ["Skip this move", "Something hurts", "Finish"]) {
    expect((await button(page, name).boundingBox())!.height, name).toBeGreaterThanOrEqual(44);
    await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a simulated set changes the mistake, and only the lab leads to it", async ({ page }) => {
  await today(page);
  await page.goto("/app/lab");
  await page.getByRole("link", { name: /Simulated set/ }).click();
  await page.getByLabel("Not deep enough", { exact: true }).fill("11");
  await button(page, "Send this set").click();
  await expect(page.getByText("Enter 1 to 200 push-ups, and no more mistakes than push-ups.")).toBeVisible();
  await page.getByLabel("Not deep enough", { exact: true }).fill("1");
  await button(page, "Send this set").click();
  await expect(page.locator("pre")).toContainText("Mistake before: pushup.shallow, open, 0.3");
  await expect(page.locator("pre")).toContainText("Mistake after: pushup.shallow, improving, 0.1");
  await shot(page, "lab");
  for (const path of ["/app/home", "/app/live"]) {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expect(page.locator('a[href*="/app/lab"]')).toHaveCount(0);
  }
});

test("after a call the workout of today starts on the same page", async ({ page }) => {
  const workout = await today(page);
  await send(page, "/consents", { kind: "calls", granted: true });
  await send(page, "/calls", { kind: "pre_workout", delaySeconds: 0 });
  await expect.poll(async () => (await read<HomeView>(page, "/home")).activeCall?.state).toBe("ringing");
  await page.goto("/app/live");
  await button(page, "Answer").click();
  await expect(page.getByText("Hi Asha, this is Maaya, your AI gym buddy.")).toBeVisible({ timeout: 20_000 });
  await button(page, "End call").click();
  await expect(heading(page, "Call ended")).toBeVisible({ timeout: 20_000 });
  const [address, length] = await page.evaluate(() => [location.href, history.length]);
  await button(page, "Start workout").click();
  await expect(heading(page, workout.items[0].name)).toBeVisible();
  expect(await page.evaluate(() => [location.href, history.length])).toEqual([address, length]);
});

test("a hold on each side counts as one set, also after a reload between the sides", async ({ page }) => {
  await page.clock.install();
  const { id } = await today(page);
  const workout = await send<WorkoutView>(page, `/workouts/${id}/type`, { type: "yoga" });
  const index = workout.items.findIndex((item) => item.eachSide && item.holdSeconds !== undefined);
  expect(index).toBeGreaterThanOrEqual(0);
  const { exerciseId, name, holdSeconds } = workout.items[index];
  await open(page, workout);
  for (const item of workout.items.slice(0, index)) {
    await expect(heading(page, item.name)).toBeVisible();
    await button(page, "Skip this move").click();
  }
  const done = async () => (await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), `maaya.workout.${id}`)).done[exerciseId];
  await button(page, "Start hold").click();
  await page.clock.runFor((3 + holdSeconds!) * 1000 + 500);
  await expect(button(page, "Other side")).toBeVisible();
  expect(await done()).toBeUndefined();
  await page.reload();
  await expect(heading(page, name)).toBeVisible();
  await button(page, "Other side").click();
  await page.clock.runFor(3_000 + 5_500);
  await button(page, "Stop").click();
  // The shorter side counts.
  expect(await done()).toMatchObject([{ holdSeconds: 5 }]);
});

const progressOf = (page: Page, { id }: WorkoutView) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!) as { done: Record<string, unknown[]>; skipped: string[] }, `maaya.workout.${id}`);
/** Two taps at one place, whatever is there by then. */
async function tapTwice(page: Page, name: string, gap: number) {
  await expect(button(page, name)).toBeEnabled();
  const box = (await button(page, name).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  // Timed in the page: from out here a busy machine made 919 ms of 300, and the app rightly took that for a new tap.
  await page.evaluate(async ([left, top, wait]) => {
    const tap = () => (document.elementFromPoint(left!, top!) as HTMLElement | null)?.click();
    tap();
    await new Promise((resolve) => setTimeout(resolve, wait));
    tap();
  }, [x, y, gap]);
}

for (const gap of [0, 80, 150, 300]) test(`the second of two taps ${gap} ms apart does nothing`, async ({ page }) => {
  const workout = await today(page);
  const [first, second] = workout.items;
  await open(page, workout);
  await tapTwice(page, "Set 1 done", gap);
  await expect(button(page, "Skip rest")).toBeEnabled();
  await expect(heading(page, "Rest")).toBeVisible();
  await tapTwice(page, "Skip rest", gap);
  await expect(button(page, "Set 2 done")).toBeEnabled();
  expect((await progressOf(page, workout)).done[first.exerciseId]).toHaveLength(1);
  await tapTwice(page, "Set 2 done", gap);
  await expect(button(page, "Set 1 done")).toBeEnabled();
  await expect(heading(page, second.name)).toBeVisible();
  expect(Object.keys((await progressOf(page, workout)).done)).toEqual([first.exerciseId]);
  await tapTwice(page, "Skip this move", gap);
  await expect(button(page, "Skip this move")).toBeEnabled();
  expect((await progressOf(page, workout)).skipped).toEqual([second.exerciseId]);
});

test("a double tap does not stop a hold or start the other side", async ({ page }) => {
  const { id } = await today(page);
  const workout = await send<WorkoutView>(page, `/workouts/${id}/type`, { type: "yoga" });
  const index = workout.items.findIndex((item) => item.eachSide && item.holdSeconds !== undefined);
  await open(page, workout);
  for (const item of workout.items.slice(0, index)) {
    await expect(heading(page, item.name)).toBeVisible();
    await button(page, "Skip this move").click();
  }
  await tapTwice(page, "Start hold", 150);
  await expect(button(page, "Stop")).toBeEnabled();
  await page.waitForTimeout(4_500);
  await tapTwice(page, "Stop", 150);
  await expect(button(page, "Other side")).toBeEnabled();
  await button(page, "Take back the first side").click();
  await expect(button(page, "Start hold")).toBeVisible();
});

test("urgent advice is not closed by the second tap on Continue", async ({ page }) => {
  await open(page, await today(page));
  await button(page, "Something hurts").click();
  await page.getByLabel("Yes", { exact: true }).click();
  await button(page, "Continue").click();
  await button(page, "Close").evaluate((close: HTMLElement) => close.click());
  await expect(button(page, "Close")).toBeEnabled();
  await expect(heading(page, "Get help now")).toBeVisible();
  await button(page, "Close").click();
  await expect(heading(page, "Workout stopped")).toBeVisible();
});

test("two quick presses of Enter count one set", async ({ page }) => {
  const workout = await today(page);
  await open(page, workout);
  await expect(button(page, "Set 1 done")).toBeEnabled();
  await button(page, "Set 1 done").focus();
  await page.keyboard.press("Enter");
  // As if the focus had stayed at the place.
  await button(page, "Skip rest").focus();
  await page.keyboard.press("Enter");
  await expect(button(page, "Skip rest")).toBeEnabled();
  await expect(heading(page, "Rest")).toBeVisible();
});

test("the last set can be taken back, in the rest, in the next move and at the end", async ({ page }) => {
  const workout = await today(page);
  const [first, second] = workout.items;
  await open(page, workout);
  await button(page, "Set 1 done").click();
  await button(page, "Take back set 1").click();
  await expect(button(page, "Set 1 done")).toBeVisible();
  expect((await progressOf(page, workout)).done[first.exerciseId]).toEqual([]);
  for (let set = 1; set <= first.sets; set++) {
    if (set > 1) await button(page, "Skip rest").click();
    await button(page, `Set ${set} done`).click();
  }
  await expect(heading(page, second.name)).toBeVisible();
  await button(page, `Take back set ${first.sets} of ${first.name}`).click();
  await expect(heading(page, first.name)).toBeVisible();
  await expect(button(page, `Set ${first.sets} done`)).toBeVisible();
  await button(page, `Set ${first.sets} done`).click();

  // To the end, where the last move is skipped by mistake.
  await stayWithTheLog(page);
  for (const item of workout.items.slice(1)) {
    await expect(heading(page, item.name)).toBeVisible();
    await button(page, "Skip this move").click();
  }
  await expect(heading(page, "How did it go?")).toBeVisible();
  const last = workout.items.at(-1)!;
  await button(page, `Back to ${last.name}`).click();
  await expect(heading(page, last.name)).toBeVisible();
  for (let set = 1; set <= last.sets; set++) {
    if (last.holdSeconds === undefined) await button(page, `Set ${set} done`).click();
    else for (const start of last.eachSide ? ["Start hold", "Other side"] : ["Start hold"]) {
      await button(page, start).click();
      await page.waitForTimeout(4_500);
      await button(page, "Stop").click();
    }
    if (set < last.sets) await button(page, "Skip rest").click();
  }
  await expect(heading(page, "How did it go?")).toBeVisible();
  await button(page, `Take back set ${last.sets} of ${last.name}`).click();
  await expect(heading(page, last.name)).toBeVisible();
  expect((await progressOf(page, workout)).done[last.exerciseId]).toHaveLength(last.sets - 1);
});

test("pain in the next move keeps the sets that were done, also after \"Stop for today\"", async ({ page }) => {
  const workout = await today(page);
  await open(page, workout);
  await button(page, "Set 1 done").click();
  await button(page, "Skip rest").click();
  await button(page, "Set 2 done").click();
  await expect(heading(page, workout.items[1].name)).toBeVisible();
  await button(page, "Something hurts").click();
  await page.getByLabel("Wrist", { exact: true }).click();
  await page.getByLabel("No", { exact: true }).click();
  await button(page, "Continue").click();
  await expect(heading(page, "Take care of it")).toBeVisible();
  await expect.poll(async () => (await read<WorkoutView>(page, `/workouts/${workout.id}`)).items.some(({ exerciseId }) => exerciseId === "push_up")).toBe(false);
  await button(page, "Stop for today").click();
  await expect(heading(page, "How did it go?")).toBeVisible();
  await expect(page.getByLabel("Knee push-up, set 1, reps")).toHaveValue("10");
  await expect(page.getByLabel("Knee push-up, set 2, reps")).toHaveValue("10");
  await button(page, "Confirm and save").click();
  await expect(heading(page, "Saved.")).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveText(["Knee push-up10, 10"]);
});

for (const isOffline of [false, true]) test(`a move that hurts takes its rest with it${isOffline ? ", without a connection" : ""}`, async ({ page, context }) => {
  const workout = await today(page);
  await open(page, workout);
  await expect.poll(() => stateOf(page, workout)).toBe("in_progress");
  await button(page, "Set 1 done").click();
  await expect(heading(page, "Rest")).toBeVisible();
  await context.setOffline(isOffline);
  await button(page, "Something hurts").click();
  await page.getByLabel("Wrist", { exact: true }).click();
  await page.getByLabel("No", { exact: true }).click();
  await button(page, "Continue").click();
  await button(page, "Stop for today").click();
  await expect(heading(page, "How did it go?")).toBeVisible();
  await button(page, "Back to the workout").click();
  await expect(button(page, "Skip this move")).toBeVisible();
  await expect(heading(page, "Rest")).toHaveCount(0);
  await expect(heading(page, workout.items[0].name)).toHaveCount(0);
});

test("\"Change type\" says why it cannot, for a saved set and for another tab", async ({ page, context }) => {
  const workout = await today(page);
  await open(page, workout);
  await expect.poll(() => stateOf(page, workout)).toBe("in_progress");
  const other = await context.newPage();
  await other.goto("/app/live");
  await expect(heading(other, workout.items[0].name)).toBeVisible();
  await button(page, "Set 1 done").click();
  await expect(heading(page, "Rest")).toBeVisible();
  await button(other, "Change type").click();
  await button(other, "Yoga").click();
  await expect(other.getByText("You have begun this workout in another tab, so its type cannot change any more.")).toBeVisible();
  expect((await read<WorkoutView>(page, `/workouts/${workout.id}`)).type).toBe(workout.type);
  await other.close();

  await button(page, "Take back set 1").click();
  await button(page, "Change type").click();
  const at = Date.now();
  await send(page, `/workouts/${workout.id}/sets`, {
    id: randomUUID(), workoutId: workout.id, exerciseId: "push_up", variant: "knee", source: "simulated", reps: 5, faultyReps: {},
    startedAt: new Date(at - 60_000).toISOString(), endedAt: new Date(at).toISOString(),
    perRep: Array.from({ length: 5 }, (_, index) => ({ index, angles: {}, faults: [] })),
  });
  await button(page, "Yoga").click();
  await expect(page.getByText("A set is already saved, so the type cannot change any more.")).toBeVisible();
  await expect(page.getByText("This workout is already closed.")).toHaveCount(0);
});

test("the log takes back the set that was done last, not the last one in the list", async ({ page }) => {
  const workout = await today(page);
  const [first, ...others] = workout.items;
  await open(page, workout);
  await stayWithTheLog(page);
  await button(page, "Skip this move").click();
  await button(page, "Set 1 done").click();
  await button(page, "Skip this move").click();
  for (const item of others.slice(1)) {
    await expect(heading(page, item.name)).toBeVisible();
    await button(page, "Skip this move").click();
  }
  await expect(heading(page, "How did it go?")).toBeVisible();
  // Everything but the first move is done, as if by hand.
  await page.evaluate(({ key, moves }) => {
    const done = Object.fromEntries(moves.map(({ exerciseId, sets }) => [exerciseId, Array.from({ length: sets }, () => ({ reps: 8, holdSeconds: 15 }))]));
    localStorage.setItem(key, JSON.stringify({ done, order: moves.flatMap(({ exerciseId, sets }) => Array(sets).fill(exerciseId)), skipped: [], restUntil: null, firstSide: null }));
  }, { key: `maaya.workout.${workout.id}`, moves: others.map(({ exerciseId, sets }) => ({ exerciseId, sets })) });
  await page.goto("/app/live");
  await expect(heading(page, first.name)).toBeVisible();
  await button(page, "Set 1 done").click();
  await page.reload();
  await button(page, "Skip rest").click();
  await expect(button(page, "Take back set 1")).toBeVisible();
  await stayWithTheLog(page);
  await button(page, "Set 2 done").click();
  await expect(heading(page, "How did it go?")).toBeVisible();
  await button(page, `Take back set 2 of ${first.name}`).click();
  await expect(heading(page, first.name)).toBeVisible();
  const { done } = await progressOf(page, workout);
  expect([done[first.exerciseId].length, done[others.at(-1)!.exerciseId].length]).toEqual([1, others.at(-1)!.sets]);
});

/** "Something hurts" is there without scrolling, at the start and further down, and lies on nothing that matters at the start. */
async function expectSafety(page: Page, where: string) {
  const hurts = button(page, "Something hurts");
  await expect(hurts, where).toHaveCount(1);
  await page.locator("main").evaluate((main) => main.scrollTo(0, 0));
  const box = (await hurts.boundingBox())!;
  expect(box.height, where).toBeGreaterThanOrEqual(44);
  for (const other of [page.getByRole("heading", { level: 1 }), page.locator("main button").filter({ hasText: /done$|^Skip rest$|^Start hold$|^Stop$/ })]) {
    const it = await other.boundingBox();
    expect(!it || it.y >= box.y + box.height || it.y + it.height <= box.y, `${where}: covers something`).toBe(true);
  }
  for (const part of [0, 0.5, 1]) {
    await page.locator("main").evaluate((main, at) => main.scrollTo(0, main.scrollHeight * at), part);
    await expect(hurts, `${where} at ${part}`).toBeInViewport({ ratio: 1 });
    await hurts.click({ trial: true, position: { x: 10, y: 24 } });
  }
  await page.locator("main").evaluate((main) => main.scrollTo(0, 0));
}

/** The move, a rest and a hold, each checked. */
async function eachView(page: Page, name: string, check: (where: string) => Promise<void>) {
  const { id } = await today(page);
  const workout = await read<WorkoutView>(page, `/workouts/${id}`);
  await open(page, workout);
  await expect(button(page, "Set 1 done")).toBeEnabled();
  await check(`${name}-move`);
  await button(page, "Set 1 done").click();
  await expect(button(page, "Skip rest")).toBeEnabled();
  await check(`${name}-rest`);
  await button(page, "Take back set 1").click();
  await expect(button(page, "Change type")).toBeVisible();
  await expect.poll(async () => (await read<WorkoutView>(page, `/workouts/${id}`)).sets).toEqual([]);
  const yoga = await send<WorkoutView>(page, `/workouts/${id}/type`, { type: "yoga" });
  await page.reload();
  for (const { name: before } of yoga.items.slice(0, yoga.items.findIndex(({ holdSeconds }) => holdSeconds !== undefined))) {
    await expect(heading(page, before)).toBeVisible();
    await button(page, "Skip this move").click();
  }
  await expect(button(page, "Start hold")).toBeEnabled();
  await check(`${name}-hold-move`);
  await button(page, "Start hold").click();
  await expect(heading(page, /^Hold /)).toBeVisible();
  await check(`${name}-hold`);
}

for (const size of WINDOWS) test(`one column in a window of ${size.width} x ${size.height}`, async ({ page }) => {
  await page.setViewportSize(size);
  await eachView(page, "wide", async (where) => {
    await shot(page, where);
    await expectColumn(page, where);
    await expectReachable(page, where);
    await expectSafety(page, where);
  });
});

for (const size of [{ width: 740, height: 360 }, { width: 640, height: 360 }]) test(`the main button is in view without scrolling at ${size.width} x ${size.height}`, async ({ page }) => {
  await page.setViewportSize(size);
  await page.clock.install();
  /** At the top, on the way and at the end, and at the end nothing is behind it. */
  const expectInView = async (name: string, where: string) => {
    const main = page.locator("main");
    await expect(button(page, name), where).toBeEnabled();
    await shot(page, `side-${size.width}-${where}`);
    for (const part of [0, 0.5, 1]) {
      await main.evaluate((element, at) => element.scrollTo(0, element.scrollHeight * at), part);
      await expect(button(page, name), `${where} at ${part}`).toBeInViewport({ ratio: 1 });
      expect((await button(page, name).boundingBox())!.height, where).toBeGreaterThanOrEqual(48);
      await button(page, name).click({ trial: true });
    }
    const [bar, skip] = await Promise.all([button(page, name).boundingBox(), button(page, "Skip this move").boundingBox()]);
    expect(skip!.y, `${where}: the end is free`).toBeGreaterThanOrEqual(bar!.y + bar!.height);
    expect(skip!.y + skip!.height, `${where}: the end is free`).toBeLessThanOrEqual(size.height);
    await expectReachable(page, where);
    await expectSafety(page, where);
  };

  const { id } = await today(page);
  const workout = await read<WorkoutView>(page, `/workouts/${id}`);
  await open(page, workout);
  await expectInView("Set 1 done", "first");
  const number = (await page.getByText(String(workout.items[0].reps), { exact: true }).boundingBox())!;
  expect(number.y + number.height, "the number is above the button").toBeLessThanOrEqual((await button(page, "Set 1 done").boundingBox())!.y);
  await button(page, "Set 1 done").click();
  await expect(heading(page, "Rest")).toBeVisible();
  await expectInView("Skip rest", "rest");
  await button(page, "Take back set 1").click();
  await expect.poll(async () => (await read<WorkoutView>(page, `/workouts/${id}`)).sets).toEqual([]);
  for (const [index, { name, holdSeconds }] of workout.items.entries()) {
    await expect(heading(page, name)).toBeVisible();
    await expectInView(holdSeconds ? "Start hold" : "Set 1 done", `move-${index + 1}`);
    if (index < workout.items.length - 1) await button(page, "Skip this move").click();
  }

  const yoga = await send<WorkoutView>(page, `/workouts/${id}/type`, { type: "yoga" });
  await page.reload();
  for (const { name, holdSeconds } of yoga.items) {
    await expect(heading(page, name)).toBeVisible();
    if (holdSeconds) break;
    await button(page, "Skip this move").click();
  }
  await expectInView("Start hold", "hold-move");
  // The clock stands still, so that the countdown and the hold wait for the checks.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  await button(page, "Start hold").click();
  await page.clock.runFor(1_000);
  await expect(heading(page, "Get ready")).toBeVisible();
  await expectInView("Stop", "countdown");
  await page.clock.runFor(3_000);
  await expect(heading(page, /^Hold /)).toBeVisible();
  await expectInView("Stop", "hold");
});

for (const size of SMALL) test(`large text can be read and reached at ${size.width} x ${size.height}`, async ({ page }) => {
  await page.setViewportSize(size);
  await eachView(page, "large", async (where) => {
    await largeText(page);
    await shot(page, where);
    await expectReachable(page, where);
    await expectSafety(page, where);
    // The bar must not cover what has to be read.
    const bar = await page.locator("main").evaluate((main) => getComputedStyle(main.lastElementChild!).position);
    expect(bar, where).toBe("static");
  });
});

test("pain advice in a workout does not wait for a server that never answers", async ({ page }) => {
  await open(page, await today(page));
  await page.route("**/pain", () => {});
  await button(page, "Something hurts").click();
  await page.getByLabel("Wrist", { exact: true }).click();
  await page.getByLabel("No", { exact: true }).click();
  await button(page, "Continue").click();
  await expect(heading(page, "Take care of it")).toBeVisible({ timeout: 5_000 });
});

test("while taps are ignored the main button is paler, and \"Something hurts\" works at once, also in the log", async ({ page }) => {
  await page.clock.install();
  await open(page, await today(page));
  await expect(button(page, "Set 1 done")).toBeEnabled();
  await expect(button(page, "Set 1 done")).toHaveCSS("opacity", "1");
  // The clock stands still, so the moment does not end.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  await button(page, "Set 1 done").click();
  await expect(button(page, "Skip rest")).toHaveCSS("opacity", "0.7");
  await button(page, "Something hurts").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await page.clock.runFor(1_000);
  await expect(button(page, "Skip rest")).toHaveCSS("opacity", "1");
  await button(page, "Skip rest").click();
  await page.clock.runFor(1_000);
  await stayWithTheLog(page);
  await button(page, "Finish").click();
  await expect(heading(page, "How did it go?")).toBeVisible();
  await expect(page.locator("main")).toHaveCSS("pointer-events", "none");
  await button(page, "Something hurts").click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("the weight can be set, stays for the next set, and is in the log", async ({ page }) => {
  // A new person with dumbbells who has not told their weight. The sample people have trained with one before.
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona: "fresh_start" });
  const reply = await page.context().request.put("/api/v1/profile", {
    data: {
      displayName: "Tara", timeZone: "Asia/Kolkata", language: { code: "en", mix: false }, experience: "new", equipment: ["dumbbells"], workoutTime: "19:00", callTime: "08:00",
      restDays: [7], weeklyGoal: 4, goals: ["strength"], injuries: [], food: "veg", reminderMinutes: 30, adultConfirmed: true,
      measurements: [{ date: "2026-12-20", heightCm: 162, weightKg: 64 }],
    },
    headers: origin(),
  });
  expect(reply.ok(), await reply.text()).toBe(true);
  let { next } = await read<HomeView>(page, "/home");
  if (!next!.when.startsWith("today")) {
    ({ home: { next } } = await send<{ home: HomeView }>(page, `/workouts/${next!.id}/decision`, { action: "move", to: { inMinutes: 5 } }));
  }
  const workout = await send<WorkoutView>(page, `/workouts/${next!.id}/type`, { type: "resistance" });
  await open(page, workout);
  await page.waitForTimeout(500);
  while (!(await button(page, "Set your weight").isVisible())) await button(page, "Skip this move").click();
  await expect(page.getByText("Pick a weight that you could lift about five more times when the set is over.")).toBeVisible();
  await shot(page, "no-weight");
  await button(page, "Set your weight").click();
  await page.getByLabel("Weight, in kg", { exact: true }).fill("201");
  await button(page, "Use this weight").click();
  await expect(page.getByText("Enter 0 to 200 kg, or leave it empty.")).toBeVisible();
  await page.getByLabel("Weight, in kg", { exact: true }).fill("7.5");
  await shot(page, "weight");
  await button(page, "Use this weight").click();
  await expect(page.getByText(/Set 1 of \d · 7\.5 kg/)).toBeVisible();
  const [name] = await page.getByRole("heading", { level: 1 }).allInnerTexts();
  const { exerciseId } = workout.items.find((item) => item.name === name)!;
  await button(page, "Set 1 done").click();
  await button(page, "Skip rest").click();
  await expect(page.getByText(/Set 2 of \d · 7\.5 kg/)).toBeVisible();
  await expect.poll(async () => (await read<WorkoutView>(page, `/workouts/${workout.id}`)).sets.find((set) => set.exerciseId === exerciseId)).toMatchObject({ weightKg: 7.5 });
});

test("when pain takes out every move that is left, one tap makes the day a rest", async ({ page }) => {
  const workout = await today(page);
  await open(page, workout);
  await expect.poll(() => stateOf(page, workout)).toBe("in_progress");
  for (let left = workout.items.length; left > 0 && !(await heading(page, "That is all for today").isVisible()); left--) {
    await button(page, "Something hurts").click();
    // The shoulder first, then the knee: together they load every move of a beginner.
    await page.getByLabel(left === workout.items.length ? "Shoulder" : left === workout.items.length - 1 ? "Knee" : "Back", { exact: true }).click();
    await page.getByLabel("No", { exact: true }).click();
    await button(page, "Continue").click();
    await button(page, "Continue without that move").click();
    await page.waitForTimeout(1_000);
  }
  await expect(heading(page, "That is all for today")).toBeVisible();
  await expect(page.getByText("No sets yet.")).toHaveCount(0);
  await shot(page, "nothing-left");
  await button(page, "Rest today").click();
  await expect(page).toHaveURL(/\/app\/home$/);
  await expect(heading(page, "You stopped early today")).toBeVisible();
  await expect(page.getByRole("link", { name: "Go on" })).toHaveCount(0);
});
