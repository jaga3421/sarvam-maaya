import { randomUUID } from "node:crypto";
import { expect, type Page, SESSION, test } from "./test";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { ProfileView } from "@/contracts/profile";

// A pain report changes the plan whatever happens to the connection or the page, and the rest after an urgent one holds.

test.describe.configure({ timeout: 90_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

const origin = () => ({ origin: test.info().project.use.baseURL! });
const post = (page: Page, path: string, data: unknown) => page.context().request.post(`/api/v1${path}`, { data, headers: origin() });
async function send<T>(page: Page, path: string, data: unknown): Promise<T> {
  const response = await post(page, path, data);
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return (await response.text().then((text) => (text ? JSON.parse(text) : null))) as T;
}
const read = async <T>(page: Page, path: string): Promise<T> => (await page.context().request.get(`/api/v1${path}`)).json() as Promise<T>;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const injuries = async (page: Page) => (await read<ProfileView>(page, "/profile")).profile!.injuries;
const stateOf = async (page: Page, id: string) => (await read<WorkoutView>(page, `/workouts/${id}`)).state;
const kept = (page: Page, key = "maaya.reports") => page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? "null"), key);
const TAKEN_OUT = "I have taken out the moves that load your knee.";
const WAITING = "Your report is not saved yet";

async function today(page: Page): Promise<string> {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona: "sample_beginner" });
  await send(page, "/consents", { kind: "calls", granted: true });
  let { next } = await read<HomeView>(page, "/home");
  if (!next!.when.startsWith("today")) {
    ({ home: { next } } = await send<{ home: HomeView }>(page, `/workouts/${next!.id}/decision`, { action: "move", to: { inMinutes: 5 } }));
  }
  return next!.id;
}
/** Nothing gets through to these paths until the function it gives back is called. See stopped.spec.ts. */
async function cut(page: Page, paths = "pain|decision") {
  await page.addInitScript((names) => {
    const real = window.fetch;
    window.fetch = (input, init) =>
      sessionStorage.getItem("test.mended") || !new RegExp(`/(${names})$`).test(String(input)) ? real(input, init) : Promise.reject(new TypeError("cut"));
  }, paths);
  return () => page.evaluate(() => sessionStorage.setItem("test.mended", "1"));
}
async function say(page: Page, urgent: "Yes" | "No") {
  await button(page, "Something hurts").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio", { name: "Knee" }).check();
  await sheet.getByRole("radio", { name: urgent, exact: true }).check();
  await sheet.getByRole("button", { name: "Continue" }).click();
}
async function train(page: Page) {
  await page.goto("/app/live?start=1");
  await expect(page.getByLabel("Reps done", { exact: true })).toBeVisible();
}

test("knee pain told offline changes the plan from the next page, and then leaves the device", async ({ page }) => {
  await today(page);
  const mend = await cut(page);
  await train(page);
  await say(page, "No");
  await expect(heading(page, "Take care of it")).toBeVisible();
  await expect(page.getByText(WAITING)).toBeVisible();
  await expect(page.getByText(TAKEN_OUT)).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/report-waiting-${page.viewportSize()!.width}.png` });
  const [report, ...more] = await kept(page);
  expect(more).toEqual([]);
  expect(report).toMatchObject({ owner: expect.any(String), area: "knee", at: expect.any(String) });
  expect(Object.keys(report).filter((key) => !["owner", "area", "at", "exerciseId"].includes(key))).toEqual([]);

  await page.goto("/app/home");
  await expect(page.getByText(WAITING)).toBeVisible();
  expect(await injuries(page)).toEqual([]);
  await mend();
  await page.goto("/app/home");
  await expect.poll(() => kept(page)).toBeNull();
  await expect(page.getByText(WAITING)).toHaveCount(0);
  expect(await injuries(page)).toMatchObject([{ area: "knee", cleared: false }]);
  const { next } = await read<HomeView>(page, "/home");
  expect(next!.moves.map(({ name }) => name)).not.toContain("Squat");
});

test("the page says that moves are taken out once the server has the report", async ({ page }) => {
  await today(page);
  const mend = await cut(page);
  await train(page);
  await say(page, "No");
  await expect(page.getByText(WAITING)).toBeVisible();
  await mend();
  await expect(page.getByText(TAKEN_OUT)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(WAITING)).toHaveCount(0);
  expect(await kept(page)).toBeNull();
});

test("urgent pain told offline starts the rest from the next page, and nothing starts, moves or rings in it", async ({ page }) => {
  const id = await today(page);
  const mend = await cut(page);
  await train(page);
  const before = Date.now();
  await say(page, "Yes");
  await expect(heading(page, "Get help now")).toBeVisible();
  const [stop] = await kept(page, "maaya.stopped");
  expect(stop).toEqual({ owner: expect.any(String), workoutId: id, restFrom: expect.any(String) });
  expect(Date.parse(stop.restFrom)).toBeGreaterThanOrEqual(before);
  expect(await kept(page)).toBeNull();

  await page.goto("/app/home");
  await expect(heading(page, "Your workout is stopped.")).toBeVisible();
  await mend();
  await page.goto("/app/home");
  await expect.poll(() => kept(page, "maaya.stopped")).toBeNull();
  const home = await read<HomeView>(page, "/home");
  expect(home.restUntil).toMatch(/^tomorrow at /);
  expect(home.activeCall).toBeNull();
  expect(await stateOf(page, id)).toBe("skipped");
  await expect(heading(page, "Time to rest")).toBeVisible();
  for (const name of ["Start workout", "Workout done", "Talk to Maaya"]) await expect(link(page, name)).toHaveCount(0);
  if (home.next) {
    const moved = await post(page, `/workouts/${home.next.id}/decision`, { action: "move", to: { inMinutes: 5 } });
    expect([moved.status(), (await moved.json()).error.code]).toEqual([409, "RESTING"]);
  }
  expect((await post(page, `/workouts/${id}/start`, { virtualPt: true })).ok()).toBe(false);
});

test("an urgent report does not wait behind another request", async ({ page }) => {
  await today(page);
  await train(page);
  // A mild report that never gets an answer.
  await page.route("**/api/v1/pain", (route) => (route.request().postDataJSON().urgent ? route.continue() : undefined));
  await say(page, "No");
  await expect(heading(page, "Take care of it")).toBeVisible({ timeout: 15_000 });
  await button(page, "Continue without that move").click();
  const sent = page.waitForResponse((response) => response.url().endsWith("/pain") && response.ok(), { timeout: 5_000 });
  await say(page, "Yes");
  await sent;
  expect((await read<HomeView>(page, "/home")).restUntil).toMatch(/^tomorrow at /);
});

test("in the log, a save that fails does not keep the report from being sent", async ({ page }) => {
  await today(page);
  await page.goto("/app/live?log=1");
  await expect(heading(page, "How did it go?")).toBeVisible();
  await page.route("**/log", () => {});
  await page.getByRole("textbox", { name: "Squat, set 1, reps" }).fill("8");
  await page.getByRole("textbox", { name: "Note (optional)" }).fill("My knee hurts a bit");
  await button(page, "Confirm and save").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio", { name: "No", exact: true }).check();
  await sheet.getByRole("button", { name: "Continue" }).click();
  await expect.poll(async () => (await injuries(page)).map(({ area }) => area), { timeout: 5_000 }).toEqual(["knee"]);
});

const signOut = (page: Page) => page.context().clearCookies({ name: SESSION });
const SIGNED_OUT = "You are signed out, so your report was not saved. Sign in and report it again.";
const OUTSIDE = /^A report made on this phone was not saved.* sign in and tell the coach again\. .*call 112\.$/;
const INSIDE = /^A report made on this phone before was not saved.* tell the coach again\./;
const people = (page: Page) => page.getByRole("heading", { name: "Who do you want to be?" });

test("knee pain told offline, and the session ends: the words stay, then the sign-in page says it too", async ({ page, context }) => {
  await today(page);
  await train(page);
  await context.setOffline(true);
  await say(page, "No");
  await expect(page.getByText(WAITING)).toBeVisible({ timeout: 10_000 });
  await signOut(page);
  await context.setOffline(false);
  await expect(page.getByText(SIGNED_OUT)).toBeVisible({ timeout: 20_000 });
  // Longer than any other request of the page needs to find out.
  await page.waitForTimeout(6_000);
  await expect(page.getByText(SIGNED_OUT)).toBeVisible();
  await expect(page.getByText(TAKEN_OUT)).toHaveCount(0);

  await button(page, "Continue without that move").click();
  await expect(people(page)).toBeVisible();
  await expect(page.getByText(OUTSIDE)).toBeVisible();
  await expect(page.getByText(/knee|pain|Asha,? .*report/i)).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/report-signed-out-${page.viewportSize()!.width}.png`, fullPage: true });
  await page.reload();
  await expect(page.getByText(OUTSIDE)).toBeVisible();

  // Somebody else signs in: what was said is gone, and the neutral words stay until they are closed.
  const sent: string[] = [];
  page.on("request", (request) => void (/\/(pain|decision)$/.test(request.url()) && sent.push(request.url())));
  await page.getByRole("button", { name: /^Ravi/ }).click();
  await expect(page.getByText("Welcome Ravi")).toBeVisible();
  await expect(page.getByText(INSIDE)).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/knee|maaya\.reports/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/report-next-person-${page.viewportSize()!.width}.png` });
  await page.reload();
  await expect(page.getByText(INSIDE)).toBeVisible();
  await button(page, "Close").click();
  await expect(page.getByText(INSIDE)).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Welcome Ravi")).toBeVisible();
  await expect(page.getByText(INSIDE)).toHaveCount(0);
  expect(sent).toEqual([]);
  expect(await injuries(page)).toEqual([]);
});

test("a log with pain in its note and an ended session: the advice comes before the sign-in page", async ({ page }) => {
  await today(page);
  const fill = async (note: string) => {
    await page.goto("/app/live?log=1");
    await page.getByRole("textbox", { name: "Squat, set 1, reps" }).fill("8");
    await page.getByRole("textbox", { name: "Note (optional)" }).fill(note);
  };
  await fill("my knee hurt");
  await signOut(page);
  await button(page, "Confirm and save").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio", { name: "Knee" }).check();
  await sheet.getByRole("radio", { name: "No", exact: true }).check();
  const refused = page.waitForResponse((response) => response.url().endsWith("/log") && response.status() === 401);
  await sheet.getByRole("button", { name: "Continue" }).click();
  await refused;
  await expect(heading(page, "Take care of it")).toBeVisible();
  await expect(page.getByText(SIGNED_OUT)).toBeVisible();
  await page.waitForTimeout(3_000);
  await expect(heading(page, "Take care of it")).toBeVisible();
  await button(page, "Okay").click();
  await expect(people(page)).toBeVisible();
  await expect(page.getByText(OUTSIDE)).toBeVisible();

  // Without pain nothing holds the page.
  await today(page);
  await fill("");
  await signOut(page);
  await button(page, "Confirm and save").click();
  await expect(people(page)).toBeVisible();
});

test("a session that ended before an urgent report never takes the advice away, and the same person's rest still starts", async ({ page, context }) => {
  const id = await today(page);
  await train(page);
  const session = (await context.cookies()).filter(({ name }) => SESSION.test(name));
  await signOut(page);
  await say(page, "Yes");
  await expect(heading(page, "Get help now")).toBeVisible();
  await expect(page.getByText(SIGNED_OUT)).toBeVisible();
  await page.waitForTimeout(6_000);
  await expect(heading(page, "Get help now")).toBeVisible();
  await expect(link(page, "Call 112")).toBeVisible();
  await expect(page.getByText(SIGNED_OUT)).toBeVisible();
  await button(page, "Close").click();
  await expect(people(page)).toBeVisible();
  await expect(page.getByText(OUTSIDE)).toBeVisible();
  await expect(page.getByText(/urgent/i)).toHaveCount(0);
  await button(page, "Close").click();
  await page.reload();
  await expect(people(page)).toBeVisible();
  await expect(page.getByText(OUTSIDE)).toHaveCount(0);

  await context.addCookies(session);
  await page.goto("/app/home");
  await expect.poll(() => stateOf(page, id)).toBe("skipped");
  await expect.poll(() => kept(page, "maaya.stopped")).toBeNull();
  expect((await read<HomeView>(page, "/home")).restUntil).toMatch(/^tomorrow at /);
  await expect(page.getByText(INSIDE)).toHaveCount(0);
});

test("a closed app and an ended session: the sign-in page says it, without the code in other words, and the same person's report is sent", async ({ page, context }) => {
  await today(page);
  await cut(page);
  await train(page);
  await say(page, "No");
  await expect(page.getByText(WAITING)).toBeVisible();
  const cookies = await context.cookies();
  await context.clearCookies();
  await page.goto("/app/home");
  await expect(page.getByLabel("Invite code")).toBeVisible();
  await expect(page.getByText(/^Something entered on this phone was not saved/)).toBeVisible();
  await expect(page.getByText(/report|coach|112/)).toHaveCount(0);
  await context.addCookies(cookies);
  await page.evaluate(() => sessionStorage.setItem("test.mended", "1"));
  await page.goto("/app/home");
  await expect.poll(async () => (await injuries(page)).map(({ area }) => area)).toEqual(["knee"]);
  await expect.poll(() => kept(page)).toBeNull();
  await expect(page.getByText(INSIDE)).toHaveCount(0);
});

test("a report of somebody else, or one older than 48 hours, is never sent", async ({ page }) => {
  await today(page);
  await page.goto("/app/home");
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await page.evaluate(() => {
    const owner = localStorage.getItem("maaya.person");
    localStorage.setItem("maaya.reports", JSON.stringify([
      { owner: "somebody-else", area: "knee", at: new Date().toISOString() },
      { owner, area: "hip", at: new Date(Date.now() - 49 * 3_600_000).toISOString() },
    ]));
  });
  await page.reload();
  await expect.poll(() => kept(page)).toBeNull();
  await page.waitForTimeout(1_000);
  expect(await injuries(page)).toEqual([]);
});
