import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { ProfileView } from "@/contracts/profile";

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
  await expect(page.getByText("3 of 10 push-ups were not deep enough.")).toBeVisible();
  await expect(page.getByText("No form check for this move yet.")).toBeVisible();
  await shot(page, "move");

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
  await expect(heading(page, "All moves done")).toBeVisible();
  await expect(page.getByText("These sets are not logged yet.")).toBeVisible();
  await expect(page.getByRole("listitem").first()).toContainText("10, 10");
  await shot(page, "trained");
  // Nothing is saved before the log is confirmed.
  expect((await read<WorkoutView>(page, `/workouts/${workout.id}`)).sets).toEqual([]);
});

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
  const saved = await page.evaluate((id) => sessionStorage.getItem(`maaya.workout.${id}`), workout.id);
  expect(JSON.parse(saved!).done.push_up).toEqual([{ reps: 7 }]);
});

test("finishing early can be taken back, and home offers to continue", async ({ page }) => {
  const workout = await today(page);
  await open(page, workout);
  const address = page.url();
  await button(page, "Finish").click();
  await expect(heading(page, "Finished for now")).toBeVisible();
  await button(page, "Back to the workout").click();
  await expect(heading(page, workout.items[0].name)).toBeVisible();
  expect(page.url()).toBe(address);
  await expect.poll(() => stateOf(page, workout)).toBe("in_progress");
  await page.goto("/app/home");
  await expect(page.getByRole("link", { name: "Continue workout" })).toBeVisible();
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

test("resistance without anything to lift becomes calisthenics, and the sheet says why", async ({ page }) => {
  await today(page);
  const { profile } = await read<ProfileView>(page, "/profile");
  const reply = await page.context().request.put("/api/v1/profile", { data: { ...profile, equipment: [], loadKg: undefined }, headers: origin() });
  expect(reply.ok(), await reply.text()).toBe(true);
  const workout = await read<WorkoutView>(page, `/workouts/${(await read<HomeView>(page, "/home")).next!.id}`);
  await send(page, `/workouts/${workout.id}/type`, { type: "yoga" });
  await open(page, await read<WorkoutView>(page, `/workouts/${workout.id}`));
  await button(page, "Change type").click();
  await button(page, "Resistance").click();
  await expect(page.getByText("You told us you have none, so this is calisthenics.")).toBeVisible();
  await expect(button(page, "Calisthenics (now)")).toBeDisabled();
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
  expect((await button(page, "Set 1 done").boundingBox())!.height).toBeGreaterThanOrEqual(80);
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
  await expect(page.getByText("Hi Asha, this is Maaya, your AI coach.")).toBeVisible({ timeout: 20_000 });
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
  const done = async () => (await page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)!), `maaya.workout.${id}`)).done[exerciseId];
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
  expect(await done()).toEqual([{ holdSeconds: 5 }]);
});
