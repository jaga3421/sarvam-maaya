import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "./test";
import type { HomeView, WorkoutView } from "@/contracts/calls";

// What was trained is not lost when the app is closed. tests/routes/people.test.ts moves the clock of the server to the
// next morning; here the sample person who missed yesterday stands in for somebody whose sets never arrived.

test.describe.configure({ timeout: 90_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

const origin = () => ({ origin: test.info().project.use.baseURL! });
async function send<T>(page: Page, path: string, data: unknown): Promise<T> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: origin() });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return (await response.text().then((text) => (text ? JSON.parse(text) : null))) as T;
}
const read = async <T>(page: Page, path: string): Promise<T> => (await page.context().request.get(`/api/v1${path}`)).json() as Promise<T>;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const CHECK = "Check yesterday’s sets";

async function enter(page: Page, persona: string): Promise<HomeView> {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona });
  return read(page, "/home");
}
async function train(page: Page): Promise<string> {
  let { next } = await enter(page, "sample_beginner");
  if (!next!.when.startsWith("today")) {
    ({ home: { next } } = await send<{ home: HomeView }>(page, `/workouts/${next!.id}/decision`, { action: "move", to: { inMinutes: 5 } }));
  }
  await page.goto("/app/live?start=1");
  await expect(page.getByLabel("Reps done", { exact: true })).toBeVisible();
  return next!.id;
}
const repsOf = async (page: Page, id: string) => (await read<WorkoutView>(page, `/workouts/${id}`)).sets.map(({ reps }) => reps);

test("each set reaches the server when it is done, and a set that is taken back leaves it", async ({ page }) => {
  const id = await train(page);
  await page.getByLabel("Reps done", { exact: true }).fill("7");
  await button(page, "Set 1 done").click();
  await expect.poll(() => repsOf(page, id)).toEqual([7]);
  await page.reload();
  await expect(heading(page, "Rest")).toBeVisible();
  await button(page, "Take back set 1").click();
  await expect.poll(() => repsOf(page, id)).toEqual([]);
  // Long before the next look at the server, which is every 15 seconds.
  await expect(button(page, "Change type")).toBeVisible();
  await page.getByLabel("Reps done", { exact: true }).fill("8");
  await button(page, "Set 1 done").click();
  await expect.poll(() => repsOf(page, id)).toEqual([8]);
});

test("sets done without a connection arrive once when it is back", async ({ page }) => {
  const id = await train(page);
  await page.route("**/workouts/**", (route) => route.abort());
  await button(page, "Set 1 done").click();
  await button(page, "Skip rest").click();
  await button(page, "Set 2 done").click();
  await expect(heading(page, "Squat")).toBeVisible();
  expect(await repsOf(page, id)).toEqual([]);
  await page.unroute("**/workouts/**");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => repsOf(page, id)).toEqual([10, 10]);
  await page.reload();
  await expect(heading(page, "Squat")).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(await repsOf(page, id)).toEqual([10, 10]);
});

test("another page shows the typed sets of this one, and they can be changed in its log", async ({ page }) => {
  const id = await train(page);
  await button(page, "Set 1 done").click();
  await expect.poll(() => repsOf(page, id)).toEqual([10]);
  await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("maaya.workout.")).forEach((key) => localStorage.removeItem(key)));
  await page.goto("/app/live?log=1");
  const box = page.getByLabel("Knee push-up, set 1, reps", { exact: true });
  await expect(box).toHaveValue("10");
  await expect(box).toBeEditable();
});

test("sets that never arrived are asked about the next day, and the streak counts them", async ({ page }) => {
  const { toConfirm, streak } = await enter(page, "skipped_yesterday");
  expect(toConfirm).toEqual({ id: expect.any(String), hasSets: false });
  await page.goto("/app/home");
  await expect(page.locator("[data-tour=plan]")).toBeVisible();
  await expect(link(page, CHECK)).toHaveCount(0);

  const { items } = await read<WorkoutView>(page, `/workouts/${toConfirm!.id}`);
  const move = items.find(({ reps }) => reps !== undefined)!;
  await page.evaluate(({ id, exerciseId }) => localStorage.setItem(`maaya.workout.${id}`, JSON.stringify({
    done: { [exerciseId]: [{ reps: 6, key: crypto.randomUUID(), at: Date.now() - 12 * 3_600_000 }] }, order: [exerciseId], undone: [], skipped: [],
    restUntil: null, firstSide: null, savedAt: Date.now() - 12 * 3_600_000,
  })), { id: toConfirm!.id, exerciseId: move.exerciseId });
  await page.reload();
  await expect(link(page, CHECK)).toBeVisible();
  await expect(link(page, "Tell Maaya")).toHaveAttribute("href", "/app/talk?log=yesterday");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/kept-home-${page.viewportSize()!.width}.png` });

  // Today's workout does not push them out.
  await page.goto("/app/live?start=1");
  await page.waitForTimeout(1_500);
  await page.goto("/app/home");
  await link(page, CHECK).click();
  await expect(heading(page, "How did it go?")).toBeVisible();
  await expect(page.getByText("This is your workout from yesterday.")).toBeVisible();
  await expect(page.getByLabel(`${move.name}, set 1, reps`, { exact: true })).toHaveValue("6");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/kept-log-${page.viewportSize()!.width}.png` });
  await button(page, "Confirm and save").click();
  await expect(heading(page, "Saved.")).toBeVisible();
  const after = await read<HomeView>(page, "/home");
  expect(after.toConfirm).toBeNull();
  expect(after.streak.current).toBeGreaterThan(streak.current);
  await page.goto("/app/home");
  await expect(page.locator("[data-tour=plan]")).toBeVisible();
  await expect(link(page, CHECK)).toHaveCount(0);
});
