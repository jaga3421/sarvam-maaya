import { randomUUID } from "node:crypto";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { DraftEntry } from "@/contracts/logs";
import type { TalkHeard, TalkReply } from "@/contracts/talk";
import { expect, type Page, test } from "./test";

// Takes the pictures of the README, as the made-up Asha: `PICTURES=1 pnpm test:e2e pictures.spec`. Look at both before
// you commit them, and change their alt texts in README.md when they show something else. The first one is also in
// public/app.webmanifest, with its size. Without PICTURES this does nothing.
const FOLDER = "public/screenshots";
// Chrome plays a beep as the microphone, so nobody's voice is recorded.
test.use({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});
test.beforeEach(async ({ context }, { project }) => {
  test.skip(!process.env.PICTURES || project.name !== "phone", "Only when somebody wants new pictures.");
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
});

async function send<T>(page: Page, path: string, data: unknown): Promise<T> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: { origin: test.info().project.use.baseURL! } });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return (await response.text().then((text) => (text ? JSON.parse(text) : null))) as T;
}
const read = async <T>(page: Page, path: string): Promise<T> => (await page.context().request.get(`/api/v1${path}`)).json() as Promise<T>;

/** Asha with calls on. Late in the evening her workout can be tomorrow, and then it moves to today. */
async function asha(page: Page): Promise<WorkoutView> {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona: "sample_beginner" });
  await send(page, "/consents", { kind: "calls", granted: true });
  let { next } = await read<HomeView>(page, "/home");
  if (!next!.when.startsWith("today")) {
    ({ home: { next } } = await send<{ home: HomeView }>(page, `/workouts/${next!.id}/decision`, { action: "move", to: { inMinutes: 45 } }));
  }
  return read(page, `/workouts/${next!.id}`);
}
async function take(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  await page.waitForTimeout(1_000);
  await page.screenshot({ path: `${FOLDER}/${name}.png`, animations: "disabled" });
}

test("the dashboard", async ({ page }) => {
  await asha(page);
  await page.goto("/app/home");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Today’s workout");
  await expect(page.locator("[data-tour=streak]")).toBeVisible();
  await take(page, "today");
});

test("the chat with the sets", async ({ page }) => {
  const { id, items } = await asha(page);
  const moves = items.slice(0, 3).map(({ exerciseId, name, reps }) => ({ exerciseId, name, reps, amounts: reps === undefined ? [20, 15] : [10, 8] }));
  const words = `${moves.map(({ name, amounts }) => `${name} ${amounts.join(" and ")}`).join(", ")}. It felt just right.`;
  const entries: DraftEntry[] = moves.map(({ exerciseId, name, reps, amounts }) => ({
    exerciseId, said: name, check: false,
    sets: amounts.map((amount) => ({ reps: reps === undefined ? null : amount, holdSeconds: reps === undefined ? amount : null, weightKg: null, check: false })),
  }));
  await page.route(/\/talk\/hear/, (route) => route.fulfill({ json: { words, draft: null, workoutId: id } satisfies TalkHeard }));
  await page.route(/\/api\/v1\/talk$/, (route) => route.fulfill({
    json: { say: "Is this right?", line: null, askPain: null, propose: { kind: "log", workoutId: id, felt: "right", entries } } satisfies TalkReply,
  }));
  await page.goto("/app/talk");
  const mic = page.getByRole("button", { name: "Talk", exact: true });
  // The page ignores the second tap of a double tap.
  await page.waitForTimeout(650);
  await mic.click();
  await expect(mic).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(650);
  await mic.click();
  await expect(page.getByRole("log").getByRole("region", { name: "Your sets", exact: true })).toBeVisible();
  await take(page, "chat");
});
