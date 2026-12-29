import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "./test";
import type { CallCard, HomeView, WorkoutView } from "@/contracts/calls";

// An urgent report that never got through, because the person left the page. The next page still closes the workout.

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
const stateOf = async (page: Page, id: string) => (await read<WorkoutView>(page, `/workouts/${id}`)).state;
const kept = (page: Page) => page.evaluate(() => localStorage.getItem("maaya.stopped"));
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${process.env.SHOTS}/stopped-${name}-${page.viewportSize()!.width}.png` });
}

/** Signs in and gives the ID of the workout of today. */
async function today(page: Page): Promise<string> {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona: "sample_beginner" });
  await send(page, "/consents", { kind: "calls", granted: true });
  let { next } = await read<HomeView>(page, "/home");
  // Late in the evening the sample person's workout is already tomorrow's, and cannot be started yet.
  if (!next!.when.startsWith("today")) {
    ({ home: { next } } = await send<{ home: HomeView }>(page, `/workouts/${next!.id}/decision`, { action: "move", to: { inMinutes: 5 } }));
  }
  return next!.id;
}
async function ring(page: Page): Promise<string> {
  const { call } = await send<{ call: CallCard }>(page, "/calls", { kind: "pre_workout", delaySeconds: 0 });
  await expect.poll(async () => (await read<HomeView>(page, "/home")).activeCall?.state).toBe("ringing");
  return call.id;
}
/**
 * Nothing that stops a workout gets through until the function it gives back is called. It is done inside the page,
 * because what a closing page still sends goes past Playwright's own interception.
 */
async function cut(page: Page) {
  await page.addInitScript(() => {
    const real = window.fetch;
    window.fetch = (input, init) =>
      sessionStorage.getItem("test.mended") || !/\/(pain|decision)$/.test(String(input)) ? real(input, init) : Promise.reject(new TypeError("cut"));
  });
  return () => page.evaluate(() => sessionStorage.setItem("test.mended", "1"));
}
async function sayUrgent(page: Page) {
  await button(page, "Something hurts").click();
  await page.getByRole("dialog").getByLabel("Yes", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Continue" }).click();
  await expect(heading(page, "Get help now")).toBeVisible();
  await button(page, "Close").click();
}

const PLACES: Record<string, (page: Page) => Promise<void>> = {
  async call(page) {
    await page.route("**/speech", (route) => route.fulfill({ status: 502, body: "" }));
    await page.goto(`/app/live?call=${await ring(page)}`);
    await button(page, "Answer").click();
    await sayUrgent(page);
  },
  async workout(page) {
    await page.goto("/app/live?start=1");
    await expect(page.getByLabel("Reps done", { exact: true })).toBeVisible();
    await sayUrgent(page);
  },
  async log(page) {
    await page.goto("/app/live?log=1");
    await expect(heading(page, "How did it go?")).toBeVisible();
    await sayUrgent(page);
  },
};

for (const [place, report] of Object.entries(PLACES)) {
  test(`an unsent urgent report in the ${place} still closes the workout from the next page`, async ({ page }) => {
    const id = await today(page);
    const mend = await cut(page);
    await report(page);
    await link(page, "Home").click();

    const held = async () => {
      await expect(heading(page, "Your workout is stopped.")).toBeVisible();
      await expect(page.getByText("We are still saving this.")).toBeVisible();
      for (const name of ["Start workout", "Go on", "Workout done", "Log workout"]) await expect(link(page, name)).toHaveCount(0);
      for (const name of ["Start workout", "Talk now", "Talk about it", "Call Maaya now", "Reschedule", "Skip", "Answer"]) {
        await expect(button(page, name)).toHaveCount(0);
      }
    };
    await expect(page.getByText("Welcome Asha")).toBeVisible();
    await held();
    await shot(page, `home-${place}`);
    // Which one and since when to rest, and nothing about why.
    expect(JSON.parse((await kept(page))!)).toEqual([{ owner: expect.any(String), workoutId: id, restFrom: expect.any(String) }]);
    await page.reload();
    await held();
    for (const address of ["/app/live", "/app/live?start=1", "/app/live?log=1"]) {
      await page.goto(address);
      await held();
    }
    await shot(page, `live-${place}`);
    expect(["planned", "in_progress"]).toContain(await stateOf(page, id));

    await mend();
    await page.goto("/app/home");
    await expect.poll(() => stateOf(page, id)).toBe("skipped");
    await expect.poll(() => kept(page)).toBeNull();
    await expect(heading(page, "Your workout is stopped.")).toBeHidden();
    const home = await read<HomeView>(page, "/home");
    expect(home.next?.id).not.toBe(id);
    expect(home.restUntil).toMatch(/^tomorrow at /);
  });
}

test("no page rings for a stopped workout", async ({ page }) => {
  await today(page);
  await cut(page);
  await PLACES.workout!(page);
  const id = await ring(page);
  await page.goto("/app/home");
  await expect(heading(page, "Your workout is stopped.")).toBeVisible();
  await expect(page.getByText("Maaya is calling")).toHaveCount(0);
  await page.goto(`/app/live?call=${id}`);
  await expect(heading(page, "Your workout is stopped.")).toBeVisible();
  await page.waitForTimeout(5_000);
  await expect(heading(page, "Maaya is calling")).toHaveCount(0);
});

test("a home that cannot load still says that the workout is stopped", async ({ page }) => {
  await today(page);
  await cut(page);
  await PLACES.workout!(page);
  await page.route("**/api/v1/home", (route) => route.abort());
  await page.goto("/app/home");
  await expect(heading(page, "We could not load your plan.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Your workout is stopped. We are still saving this.")).toBeVisible();
});

test("the full report goes alone when it gets through, and a refused one leaves the stop", async ({ page }) => {
  const id = await today(page);
  const sent: string[] = [];
  page.on("requestfinished", (request) => void (/\/(pain|decision)$/.test(request.url()) && sent.push(request.url().split("/").pop()!)));
  const mend = await cut(page);
  await PLACES.workout!(page);
  expect(await kept(page)).not.toBeNull();
  await mend();
  await expect.poll(() => kept(page), { timeout: 20_000 }).toBeNull();
  expect(sent).toEqual(["pain"]);
  expect((await read<HomeView>(page, "/home")).restUntil).toMatch(/^tomorrow at /);
  expect(await stateOf(page, id)).toBe("skipped");

  const other = await today(page);
  await page.route("**/api/v1/pain", (route) => route.fulfill({ status: 400, json: { error: { code: "INVALID_INPUT", message: "No.", retryable: false } } }));
  await PLACES.workout!(page);
  await expect.poll(() => stateOf(page, other)).toBe("skipped");
  await expect.poll(() => kept(page)).toBeNull();
});

test("another person in this browser neither sees nor sends it", async ({ page }) => {
  const id = await today(page);
  await page.goto("/app/home");
  await expect(link(page, "Start workout")).toBeVisible();
  await page.evaluate((workoutId) => localStorage.setItem("maaya.stopped", JSON.stringify([{ owner: "somebody-else", workoutId }])), id);
  const sent: string[] = [];
  page.on("request", (request) => void (request.url().endsWith("/decision") && sent.push(request.url())));
  await page.reload();
  await expect(link(page, "Start workout")).toBeVisible();
  await expect.poll(() => kept(page)).toBeNull();
  await page.waitForTimeout(1_000);
  expect(sent).toEqual([]);
  expect(await stateOf(page, id)).not.toBe("skipped");
});
