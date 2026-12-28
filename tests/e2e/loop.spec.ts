import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "./test";
import type { HomeView } from "@/contracts/calls";

// The whole loop in one browser, by taps only: docs 02a, section 11.1, point 2. The other files test each part closely.
test.describe.configure({ timeout: 180_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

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
  await page.getByRole("button", { name: /^Start fresh/ }).click();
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
  await expect(heading(page, "Your plan")).toBeVisible();
}

test("a visitor walks from the invite code to a longer streak", async ({ page }) => {
  // Whatever a page may ask for, the microphone is refused.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });

  await test.step("1. A wrong code is refused, and the right one shows five choices", async () => {
    await page.goto("/login");
    await page.getByLabel("Invite code").fill("nope");
    await button(page, "Continue").click();
    await expect(page.getByText("That code did not work.")).toBeVisible();
    await page.getByLabel("Invite code").fill("test-invite");
    await button(page, "Continue").click();
    await expect(page.getByRole("heading", { name: "Who is training today?" })).toBeVisible();
    await expect(page.getByRole("listitem").getByRole("button")).toHaveCount(5);
    await shot(page, "1-people");
  });

  await test.step("2. Start fresh with dumbbells, then take them away in Settings", async () => {
    await setUpFresh(page);
    await expect(page.getByText("Resistance").first()).toBeVisible();
    await shot(page, "2-plan");
    await button(page, "Looks good").click();
    await sheet(page).getByRole("button", { name: "Not now" }).click();
    await expect(page.getByText("Hi Meena")).toBeVisible();
    const days = (await typesOf(page)).filter(({ type }) => type === "resistance").map(({ date }) => date);
    expect(days.length).toBeGreaterThan(0);

    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await button(page, "Change: What you have").click();
    await sheet(page).getByLabel("Nothing", { exact: true }).check();
    await expect(sheet(page).getByLabel("Dumbbells", { exact: true })).not.toBeChecked();
    await sheet(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/Resistance needs dumbbells, a band or filled bottles/)).toBeInViewport({ ratio: 1 });
    await shot(page, "2-settings");
    const after = await typesOf(page);
    expect(after.filter(({ date }) => days.includes(date)).map(({ type }) => type)).toEqual(days.map(() => "calisthenics"));
  });

  let before!: HomeView;
  await test.step("3. As Asha: the coach calls, and the workout moves to later today", async () => {
    await button(page, "Switch person").click();
    // Asha is there at two moments. This one trained yesterday, so the streak can grow.
    await page.getByRole("button", { name: /^Asha, just started/ }).click();
    await expect(page.getByText("Hi Asha")).toBeVisible();
    before = await homeOf(page);
    // Late in the evening the sample person's workout is already tomorrow's.
    if (!before.next!.when.startsWith("today")) {
      const moved = await page.context().request.post(`/api/v1/workouts/${before.next!.id}/decision`, {
        data: { action: "move", to: { inMinutes: 5 } }, headers: { origin: test.info().project.use.baseURL! },
      });
      expect(moved.ok()).toBe(true);
      await page.reload();
    }
    await button(page, "Let the coach call you").click();
    await button(page, "Yes, call me").click();
    await button(page, "Call coach now").click();
    await page.getByRole("link", { name: "Answer" }).click({ timeout: 30_000 });
    await button(page, "Answer").click();
    await button(page, "Later today").click({ timeout: 30_000 });
    await shot(page, "3-later");
    await sheet(page).getByLabel("New time today").fill("23:59");
    await sheet(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Moved to today at 11:59 PM")).toBeVisible();
    await expect(heading(page, "Call ended")).toBeVisible({ timeout: 25_000 });
    await page.getByRole("link", { name: "Home" }).click();
    await expect(heading(page, "11:59")).toBeVisible();
    await shot(page, "3-home");
  });

  await test.step("4. Ten push-ups, three of them shallow, and the coach calls back about them", async () => {
    await page.goto("/app/lab/set");
    await expect(page.getByLabel("Not deep enough", { exact: true })).toHaveValue("3");
    await button(page, "Send this set").click();
    await expect(page.locator("pre")).toContainText("Mistake after: pushup.shallow");
    await page.goto("/app/home");
    await page.getByRole("link", { name: "I did train" }).click();
    await expect(heading(page, "How did it go?")).toBeVisible();
    await expect(page.getByText("10 reps, counted")).toBeVisible();
    await page.getByLabel("Squat, set 1, reps", { exact: true }).fill("12");
    await shot(page, "4-log");
    await button(page, "Confirm and save").click();
    await expect(heading(page, "Saved.")).toBeVisible();
    await expect(heading(page, "Coach is calling")).toBeVisible({ timeout: 30_000 });
    const lines = await linesOf(page);
    await button(page, "Answer").click();
    await button(page, "Hard").click({ timeout: 30_000 });
    await expect(heading(page, "Call ended")).toBeVisible({ timeout: 25_000 });
    expect((await lines()).join("\n")).toMatch(/3 of (?:your )?10 push-ups were not deep enough.*Lower your chest/is);
  });

  await test.step("5. Home shows the longer streak, one more workout and the form note", async () => {
    await page.getByRole("link", { name: "Home" }).click();
    await expect(page.getByText("Today’s workout is done. Nice work.")).toBeVisible();
    await shot(page, "5-home");
    const { streak, week, insight } = await homeOf(page);
    expect([streak.current, week.done]).toEqual([before.streak.current + 1, before.week.done + 1]);
    await expect(page.getByText(`${streak.current} in a row`)).toBeVisible();
    await expect(page.getByText(`${week.done} of ${week.goal} workouts`)).toBeVisible();
    expect(insight.text).toContain("push-up depth: 3 of 10 reps");
    await expect(page.getByText(insight.text)).toBeVisible();
  });
});
