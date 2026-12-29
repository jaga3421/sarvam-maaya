import { randomUUID } from "node:crypto";
import { MIC, put, REAL } from "./mic";
import { expect, type Page, test } from "./test";
import type { HomeView } from "@/contracts/calls";
import type { LogSaved } from "@/contracts/workouts";
import { localTime } from "@/domain/time";

// The whole loop in one browser, by taps only: docs 02a, section 11.1, point 2. The other files test each part closely.
test.describe.configure({ timeout: 180_000 });
// Chrome plays a beep as the microphone, so nobody's voice is recorded. The app hears a fixed note in it: see adapters/sarvam/fake.ts.
// With E2E_REAL=1 it plays a spoken sentence, and the real Sarvam hears it.
test.use({ launchOptions: { args: MIC } });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

/** The title of the card says when only a part of the moves was told. */
const DONE = /^(Done for today\. Nice work\.|You did \d of \d moves\. That counts\.)$/;

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });
const sheet = (page: Page) => page.getByRole("dialog");
const homeOf = async (page: Page) => (await page.context().request.get("/api/v1/home")).json() as Promise<HomeView>;
const typesOf = async (page: Page) => {
  const { next, upcoming } = await homeOf(page);
  return [next!, ...upcoming].map(({ date, type }) => ({ date, type }));
};

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.SHOTS}/loop-${name}-${page.viewportSize()!.width}.png` });
}
/** Keeps every line the coach says from now on, because with the short sound of the tests one can be gone at once. */
async function linesOf(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const lines: string[] = [];
    new MutationObserver(() => {
      const line = document.querySelector("[role=log] p[tabindex]")?.textContent;
      if (line && line !== lines.at(-1)) lines.push(line);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
    Object.assign(window, { coachLines: lines });
  });
  return () => page.evaluate(() => (window as unknown as { coachLines: string[] }).coachLines);
}

async function setUpFresh(page: Page) {
  const next = () => button(page, "All good, next").click();
  const tap = (text: string) => page.getByLabel(text, { exact: true }).click();
  await page.getByRole("button", { name: "Set it up yourself" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/);
  await page.getByLabel("Name", { exact: true }).fill("Meena");
  await page.getByLabel("Date of birth").fill("1998-05-05");
  await next();
  await expect(heading(page, "Measurements")).toBeVisible();
  await page.getByLabel("Height, in cm", { exact: true }).fill("162");
  await page.getByLabel("Weight, in kg", { exact: true }).fill("64");
  await next();
  for (let card = 1; card < 4; card++) {
    await expect(page.getByText(`Card ${card} of 4`)).toBeAttached();
    await button(page, "Next card").click();
  }
  await button(page, "Let’s start").click();
  await tap("I am new to this");
  await tap("Dumbbells");
  await tap("Get stronger");
  await page.getByRole("group", { name: "Does anything hurt now?" }).getByLabel("Nothing").click();
  await next();
  await expect(heading(page, "Set your times")).toBeVisible();
  await next();
  await expect(heading(page, "Last step")).toBeVisible();
}

test("a visitor walks from the invite code to a longer streak", async ({ page }) => {
  // Whatever a page may ask for, the microphone is refused.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });

  await test.step("1. A wrong code is refused, and the right one shows two people", async () => {
    await page.goto("/login");
    await page.getByLabel("Invite code").fill("nope");
    await button(page, "Continue").click();
    await expect(page.getByText("That code did not work.")).toBeVisible();
    await page.getByLabel("Invite code").fill("test-invite");
    await button(page, "Continue").click();
    await expect(page.getByRole("heading", { name: "Who do you want to be?" })).toBeVisible();
    await expect(page.getByRole("listitem").getByRole("button")).toHaveCount(2);
    await shot(page, "1-people");
  });

  await test.step("2. Set it up with dumbbells, then take them away in Settings", async () => {
    await setUpFresh(page);
    await shot(page, "2-last-step");
    await button(page, "Begin").click();
    await expect(page.getByText("Welcome Meena")).toBeVisible();
    const days = (await typesOf(page)).filter(({ type }) => type === "resistance").map(({ date }) => date);
    expect(days.length).toBeGreaterThan(0);

    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await button(page, "Change: What you have").click();
    await sheet(page).getByLabel("Nothing", { exact: true }).check();
    await expect(sheet(page).getByLabel("Dumbbells", { exact: true })).not.toBeChecked();
    await sheet(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/For weights you need dumbbells, a band, filled bottles or a gym/)).toBeInViewport({ ratio: 1 });
    await shot(page, "2-settings");
    const after = await typesOf(page);
    expect(after.filter(({ date }) => days.includes(date)).map(({ type }) => type)).toEqual(days.map(() => "calisthenics"));
  });

  let before!: HomeView;
  await test.step("3. As Asha: the coach calls, and the workout moves to later today", async () => {
    await button(page, "Switch person").click();
    // She trained yesterday, so the streak can grow.
    await page.getByRole("button", { name: /Asha, about to work out/ }).click();
    await expect(page.getByText("Welcome Asha")).toBeVisible();
    before = await homeOf(page);
    // Late in the evening the sample person's workout is already tomorrow's.
    if (!before.next!.when.startsWith("today")) {
      const moved = await page.context().request.post(`/api/v1/workouts/${before.next!.id}/decision`, {
        data: { action: "move", to: { inMinutes: 5 } }, headers: { origin: test.info().project.use.baseURL! },
      });
      expect(moved.ok()).toBe(true);
      await page.reload();
    }
    await button(page, "Talk now").click();
    await button(page, "Yes, call me").click();
    await button(page, "Later today").click({ timeout: 30_000 });
    await shot(page, "3-later");
    await sheet(page).getByLabel("New time today").fill("23:59");
    await sheet(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Moved to today at 11:59 PM")).toBeVisible();
    await expect(heading(page, "Call ended")).toBeVisible({ timeout: 25_000 });
    await page.getByRole("link", { name: "Home" }).click();
    await expect(heading(page, "Today’s workout: 11:59 PM")).toBeVisible();
    await shot(page, "3-home");
  });

  await test.step("4. Ten push-ups, three of them shallow, and the coach calls back about them", async () => {
    await page.goto("/app/lab/set");
    await expect(page.getByLabel("Not deep enough", { exact: true })).toHaveValue("3");
    await button(page, "Send this set").click();
    await expect(page.locator("pre")).toContainText("Mistake after: pushup.shallow");
    await page.goto("/app/live?log=1");
    await expect(heading(page, "How did it go?")).toBeVisible();
    await expect(page.getByText("10 reps, counted")).toBeVisible();
    await page.getByLabel("Squat, set 1, reps", { exact: true }).fill("12");
    await shot(page, "4-log");
    await button(page, "Confirm and save").click();
    await expect(heading(page, "Saved.")).toBeVisible();
    await expect(heading(page, "Maaya is calling")).toBeVisible({ timeout: 30_000 });
    const lines = await linesOf(page);
    await button(page, "Answer").click();
    await button(page, "Hard").click({ timeout: 30_000 });
    await button(page, "Okay, bye").click({ timeout: 30_000 });
    await expect(heading(page, "Call ended")).toBeVisible({ timeout: 25_000 });
    expect((await lines()).join("\n")).toMatch(/3 of (?:your )?10 push-ups were not deep enough.*Lower your chest/is);
  });

  await test.step("5. Home shows the longer streak and one more workout", async () => {
    await page.getByRole("link", { name: "Home" }).click();
    await expect(page.getByText(DONE)).toBeVisible();
    await shot(page, "5-home");
    const { streak, week, insight } = await homeOf(page);
    expect([streak.current, week.done]).toEqual([before.streak.current + 1, before.week.done + 1]);
    await expect(page.getByRole("heading", { name: `${streak.current} workouts in a row` })).toBeVisible();
    expect(insight.text).toContain("push-up depth: 3 of 10 reps");
  });
});

test.describe("the loop of the demo", () => {
  test.use({ tour: true });

  const post = async (page: Page, path: string, data: unknown) => {
    const response = await page.context().request.post(`/api/v1${path}`, { data, headers: { origin: test.info().project.use.baseURL! } });
    expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  };
  /** The page ignores what comes right after a tap, because that was meant for what stood there before. */
  const settle = (page: Page) => page.waitForTimeout(700);

  async function seeTour(page: Page, name: string) {
    const tour = page.getByRole("dialog", { name: "A short tour" });
    await expect(tour).toBeVisible({ timeout: 20_000 });
    await shot(page, `${name}-tour`);
    for (let step = 0; step < 6 && !(await tour.getByRole("button", { name: "Done" }).isVisible()); step++) await tour.getByRole("button", { name: "Next" }).click();
    await tour.getByRole("button", { name: "Done" }).click();
    await expect(tour).toBeHidden();
  }
  /** The day and the time of this run must not matter: a strength workout of today. "In five minutes" can be tomorrow. */
  async function trainToday(page: Page): Promise<HomeView> {
    let { next } = await homeOf(page);
    if (!next!.when.startsWith("today")) {
      await post(page, `/workouts/${next!.id}/decision`, { action: "move", to: { day: "today", time: "23:59" } });
      // On its new day it is another workout.
      ({ next } = await homeOf(page));
    }
    if (next!.type !== "calisthenics") await post(page, `/workouts/${next!.id}/type`, { type: "calisthenics" });
    await page.reload();
    await expect(heading(page, /^Today’s workout: /)).toBeVisible();
    return homeOf(page);
  }
  async function answerCall(page: Page) {
    await expect(heading(page, "Maaya is calling")).toBeVisible({ timeout: 30_000 });
    await settle(page);
    await button(page, "Answer").click();
    await expect(button(page, "End call")).toBeVisible({ timeout: 30_000 });
  }
  async function endCall(page: Page) {
    await button(page, "End call").click();
    await expect(heading(page, "Call ended")).toBeVisible({ timeout: 25_000 });
    await settle(page);
    await page.getByRole("link", { name: "Home" }).click();
  }

  const callNow = async (page: Page) => (await homeOf(page)).activeCall;

  /** Moves of the card in its order: the plan of that day decides which squat is meant, and asks to check it. */
  const TODAY = { rows: [/push-up.*10, 8/i, /squat.*12/i], kept: [["push_up", [10, 8]], ["squat", [12]]] };
  const YESTERDAY = { rows: [/goblet squat.*12.*please check/i, /push-up.*10, 8/i], kept: [["goblet_squat", [12]], ["push_up", [10, 8]]] };
  /** Says the sets in the chat, checks the card and saves it. The server must have kept just that. */
  async function tellSets(page: Page, name: string, { rows, kept: wanted } = TODAY) {
    const mic = button(page, "Talk");
    const ms = await put("Push-ups 10, 8 and squats 12. It was hard.");
    await settle(page);
    await mic.click();
    await expect(mic).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(REAL ? ms + 700 : ms);
    await mic.click();
    const sets = page.getByRole("region", { name: "Your sets" });
    await expect(sets).toBeVisible({ timeout: 20_000 });
    if (REAL) console.log(`${name}: ${(await page.getByRole("log").innerText()).replace(/\s+/g, " ").slice(-420)}`);
    else await expect(page.getByRole("log")).toContainText("Push-ups 10, 8 and squats 12.");
    // The real model may name the moves in another order, and may ask to check a move that was not in the plan.
    if (REAL) await expect(sets).toContainText(/push-up\s*10, 8/i);
    else await expect(sets.getByRole("listitem")).toHaveText(rows);
    await expect(sets.getByLabel("Hard", { exact: true })).toBeChecked();
    await settle(page);
    await shot(page, `${name}-sets`);
    const saved = page.waitForResponse((response) => response.url().endsWith("/log") && response.request().method() === "POST");
    await sets.getByRole("button", { name: "Save my workout" }).click();
    const { log } = (await (await saved).json()) as LogSaved;
    expect(log.felt).toBe("hard");
    const kept = log.entries.map(({ exerciseId, sets: done }) => [exerciseId, done.map(({ reps }) => reps)]);
    if (REAL) {
      expect(kept).toHaveLength(2);
      expect(kept).toContainEqual(["push_up", [10, 8]]);
      expect(kept).toContainEqual([expect.stringContaining("squat"), [12]]);
    } else expect(kept).toEqual(wanted);
    await expect(page.getByText("Saved ✓")).toBeVisible();
  }

  /** Yesterday was missed in the app only: a tap on that day, and the sets. */
  async function tellYesterday(page: Page) {
    const { streak, toConfirm } = await homeOf(page);
    expect(toConfirm).not.toBeNull();
    await page.locator("[data-tour=streak]").getByRole("listitem").nth(5).getByRole("button").click();
    await page.getByRole("link", { name: "I did it. Tell Maaya" }).click();
    await expect(page).toHaveURL(/\/app\/talk\?log=yesterday$/);
    await expect(page.getByRole("log")).toContainText("Tell me what you did yesterday.");
    await tellSets(page, "Ravi-yesterday", YESTERDAY);
    await page.goto("/app/home");
    const after = await homeOf(page);
    expect(after.toConfirm).toBeNull();
    expect(after.streak.current).toBeGreaterThan(streak.current);
    expect(after.plan.today.workout?.state).not.toBe("done");
  }

  const PEOPLE = [
    { name: "Asha", choose: (page: Page) => page.getByRole("button", { name: /Asha, about to work out/ }).click() },
    { name: "Ravi", choose: (page: Page) => page.getByRole("button", { name: /Ravi, missed yesterday/ }).click() },
    {
      name: "Meena", choose: async (page: Page) => {
        await setUpFresh(page);
        await button(page, "Allow calls").click();
        await button(page, "Yes, call me").click();
        await expect(page.getByText("Yes, she may call you.")).toBeVisible();
        await button(page, "Begin").click();
      },
    },
  ];
  for (const { name, choose } of PEOPLE) {
    test(`${name}: the tour, a call before, the sets by voice in the chat, a call after, and a longer streak`, async ({ page }) => {
      test.skip(localTime(new Date().toISOString(), "Asia/Kolkata") >= "23:54", "Today would end during this test.");
      if (page.viewportSize()!.width < 400) await page.setViewportSize({ width: 360, height: 640 });
      await post(page, "/invite", { code: "test-invite" });
      await page.goto("/login?demo");
      await choose(page);
      await expect(page.getByText(`Welcome ${name}`)).toBeVisible({ timeout: 20_000 });
      // Meena has said yes on the last page of her setup.
      if (name !== "Meena") {
        await button(page, "Allow calls").click();
        await button(page, "Yes, call me").click();
        await shot(page, `${name}-ready`);
        await button(page, "Go on").click();
      }
      await seeTour(page, name);
      if (name === "Ravi") await test.step("the workout of yesterday", () => tellYesterday(page));
      const before = await trainToday(page);
      await expect(page.getByRole("dialog", { name: "A short tour" })).toHaveCount(0);
      await shot(page, `${name}-home`);

      await test.step("the call before", async () => {
        await button(page, "Talk now").click();
        // A new person has said yes in the setup.
        if (!before.callsConsent) await button(page, "Yes, call me").click();
        await expect(button(page, "End call")).toBeVisible({ timeout: 30_000 });
        expect(await callNow(page)).toMatchObject({ kind: "pre_workout", workout: { id: before.next!.id } });
        await shot(page, `${name}-before`);
        await endCall(page);
      });

      await test.step("the sets, by voice", async () => {
        await page.getByRole("link", { name: "Workout done" }).click();
        await expect(page).toHaveURL(/\/app\/talk\?log=today$/);
        await expect(page.getByRole("log")).toContainText(`Well done, ${name}. Tell me what you did.`);
        await tellSets(page, name);
      });

      await test.step("the call after opens by itself", async () => {
        await expect(heading(page, "Maaya is calling")).toBeVisible({ timeout: 30_000 });
        expect(await callNow(page)).toMatchObject({ kind: "post_workout", workout: { id: before.next!.id } });
        const lines = await linesOf(page);
        await answerCall(page);
        await expect(button(page, "Hard")).toBeVisible({ timeout: 30_000 });
        // Nobody has seen these sets. Asha and Ravi have an older workout with push-ups that were not deep enough.
        const said = (await lines()).join("\n");
        expect(said).toContain("Well done");
        expect(said).not.toMatch(/deep|chest|elbow/i);
        await shot(page, `${name}-after`);
        await endCall(page);
      });

      await expect(heading(page, DONE)).toBeVisible({ timeout: 20_000 });
      const { streak, week } = await homeOf(page);
      expect([streak.current, week.done]).toEqual([before.streak.current + 1, before.week.done + 1]);
      await expect(page.getByRole("heading", { name: new RegExp(`^${streak.current} workouts? in a row$`) })).toBeVisible();
      await shot(page, `${name}-done`);
    });
  }
});
