import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "./test";
import type { HomeView } from "@/contracts/calls";

type Person = "sample_beginner" | "skipped_yesterday" | "not_a_beginner" | "fresh_start";

test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

/** Signs in as a sample person and returns what the server would show them. */
async function signIn(page: Page, persona: Person): Promise<HomeView> {
  const headers = { origin: test.info().project.use.baseURL! };
  const { request } = page.context();
  expect((await request.post("/api/v1/invite", { data: { code: "test-invite" }, headers })).status()).toBe(204);
  expect((await request.post("/api/v1/session", { data: { persona }, headers })).ok()).toBe(true);
  return (await (await request.get("/api/v1/home")).json()) as HomeView;
}

/** Changes the server's answer, for states that depend on the clock or on later features. */
const changeHome = (page: Page, change: (home: HomeView) => Partial<HomeView>) =>
  page.route("**/api/v1/home", async (route) => {
    const response = await route.fetch();
    const home = (await response.json()) as HomeView;
    await route.fulfill({ response, json: { ...home, ...change(home) } });
  });

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${process.env.SHOTS}/home-${name}-${page.viewportSize()!.width}.png`, fullPage: true });
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const streakCard = (page: Page) => page.locator("[data-tour=streak]");
/** Every button but the seven days. */
const buttons = (page: Page) => page.locator("main button:not([aria-haspopup]):visible");

for (const [persona, name, streak, note] of [
  ["sample_beginner", "Asha", "5 workouts in a row", "Work on push-up depth: 3 of 10 reps last time."],
  ["skipped_yesterday", "Ravi", "0 workouts in a row", "Work on push-up depth: 3 of 10 reps last time."],
  ["not_a_beginner", "Ravi", "4 workouts in a row", "Log a workout and your progress shows up here."],
] as const) {
  test(`${persona} sees their own plan`, async ({ page }) => {
    const home = await signIn(page, persona);
    await page.goto("/app/home");
    await expect(page.getByText(`Hi ${name}`)).toBeVisible();
    await expect(page.getByText("Demo data")).toBeVisible();
    const [, time] = home.next!.when.split(" at ");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(time!);
    for (const move of home.next!.moves) await expect(page.locator("section", { has: page.getByRole("heading", { level: 1 }) }).getByText(move.name, { exact: true })).toBeVisible();
    await expect(streakCard(page)).toContainText(streak);
    await expect(streakCard(page).getByRole("listitem")).toHaveCount(7);
    if (persona === "skipped_yesterday") await expect(streakCard(page)).toContainText("Best: 4");
    else await expect(streakCard(page)).not.toContainText("Best");
    await expect(page.getByText(note)).toBeVisible();
    await expect(buttons(page)).toHaveText(["Change time", "Skip", "Let the coach call you"]);
    expect(await fits(page)).toBe(true);
    await shot(page, persona);
  });
}

test("someone who starts fresh is sent to set up first, and a visitor without a session to sign in", async ({ page }) => {
  await page.goto("/app/home");
  await expect(page).toHaveURL(/\/login$/);
  await page.context().request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: { origin: test.info().project.use.baseURL! } });
  await page.context().request.post("/api/v1/session", { data: { persona: "fresh_start" }, headers: { origin: test.info().project.use.baseURL! } });
  await page.goto("/app/home");
  await expect(page).toHaveURL(/\/app\/onboarding$/);
});

test("a session that ends while the page is open leads to sign in", async ({ page }) => {
  await signIn(page, "sample_beginner");
  await page.goto("/app/home");
  await expect(page.getByRole("button", { name: "Skip" })).toBeVisible();
  await page.context().request.delete("/api/v1/session", { headers: { origin: test.info().project.use.baseURL! } });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page).toHaveURL(/\/login$/);
});

test("changing the time saves it, and names the workout that made room", async ({ page }) => {
  const home = await signIn(page, "sample_beginner");
  await page.goto("/app/home");
  await page.getByRole("button", { name: "Change time" }).click();
  await shot(page, "change");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Tomorrow" }).check();
  await dialog.getByLabel("Time").fill("");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Choose a time.")).toBeVisible();
  await dialog.getByLabel("Time").fill("18:30");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("6:30 PM");
  // After 10 PM in India the sample person's workout is already tomorrow's, so nothing has to make room.
  if (home.next!.when.startsWith("today")) {
    await expect(page.getByText(/^Your workout is now tomorrow at 6:30 PM\. \w+day’s workout moved to \w+day \d+ \w+\.$/)).toBeVisible();
  }
  await shot(page, "moved");
});

test("a time that has passed offers another one as a button", async ({ page }) => {
  await signIn(page, "sample_beginner");
  await page.goto("/app/home");
  await page.getByRole("button", { name: "Change time" }).click();
  const dialog = page.getByRole("dialog");
  // Midnight today has always passed. The offer is noon today, or midnight tomorrow once noon has passed too.
  await dialog.getByRole("radio", { name: "Today" }).check();
  await dialog.getByLabel("Time").fill("00:00");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("That time has already passed.")).toBeVisible();
  await shot(page, "past");
  const offer = dialog.getByRole("button", { name: /^(Today at 12:00 PM|Tomorrow at 12:00 AM)$/ });
  const [day, time] = (await offer.innerText()).split(" at ");
  await offer.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(day!);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(time!);
});

test("skipping asks once, and can be left alone", async ({ page }) => {
  const home = await signIn(page, "sample_beginner");
  await page.goto("/app/home");
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByRole("dialog", { name: "Skip this workout?" })).toContainText("Your streak starts again.");
  await shot(page, "skip");
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(streakCard(page)).toContainText("5 workouts in a row");

  await page.getByRole("button", { name: "Skip" }).click();
  await page.route("**/decision", (route) => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Skip it" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("We could not connect.");
  await page.getByRole("button", { name: "Skip it" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("Workout skipped.")).toBeVisible();
  await expect(streakCard(page)).toContainText("Best: 5");
  if (home.next!.when.startsWith("today")) await expect(page.getByText("No workout today. Here is your next one.")).toBeVisible();
  await shot(page, "skipped");
});

for (const [mark, text] of [["done", "Today’s workout is done. Nice work."], ["rest", "Today is a rest day."]] as const) {
  test(`a day marked ${mark} points at the next workout`, async ({ page }) => {
    await signIn(page, "sample_beginner");
    await changeHome(page, ({ next, upcoming, week: old, serverNow, timeZone }) => {
      const today = new Intl.DateTimeFormat("sv-SE", { timeZone }).format(new Date(serverNow));
      const later = [next!, ...upcoming].filter((workout) => workout.date !== today);
      return { next: later[0]!, upcoming: later.slice(1), week: { ...old, days: old.days.map((day) => (day.date === today ? { ...day, mark } : day)) } };
    });
    await page.goto("/app/home");
    await expect(page.getByText(text)).toBeVisible();
    await shot(page, mark);
  });
}

for (const [name, state, text] of [
  ["", {}, "Nothing planned for the next days."],
  [" and an open injury", { hasInjury: true }, "Rest until your injury is cleared."],
  [" and the rest after an urgent report", { hasInjury: true, restUntil: "tomorrow at 3:00 PM" }, "You are resting until tomorrow at 3:00 PM."],
] as const) test(`with no workout${name}, and while the coach rings`, async ({ page }) => {
  await signIn(page, "sample_beginner");
  await changeHome(page, ({ next, serverNow }) => ({
    next: null, upcoming: [], ...state,
    activeCall: {
      id: randomUUID(), kind: "pre_workout", state: "ringing", workout: next!, ringEndsAt: new Date(Date.parse(serverNow) + 50_000).toISOString(),
    },
  }));
  await page.goto("/app/home");
  await expect(page.getByRole("heading", { name: "Nothing planned." })).toBeVisible();
  await expect(page.getByText(text)).toBeVisible();
  await expect(page.getByText("Coach is calling")).toBeVisible();
  await expect(buttons(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Coming up" })).toBeHidden();
  await shot(page, "empty");
});

test("loading holds the space, and a first failure can be tried again", async ({ page }) => {
  await signIn(page, "sample_beginner");
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/home", async (route) => { await held; await route.fulfill({ status: 500, body: "" }); }, { times: 1 });
  await page.goto("/app/home");
  await expect(page.getByText("Loading your plan…")).toBeAttached();
  await shot(page, "loading");
  release();
  await expect(page.getByRole("heading", { name: "We could not load your plan." })).toBeVisible();
  await shot(page, "failed");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Hi Asha")).toBeVisible();
});

test("a failed refresh keeps the last data, and being offline does too", async ({ page, context }) => {
  await signIn(page, "sample_beginner");
  await page.goto("/app/home");
  await expect(streakCard(page)).toContainText("5 workouts in a row");
  await page.route("**/api/v1/home", (route) => route.fulfill({ status: 500, body: "" }));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText("Could not refresh.")).toBeVisible();
  await expect(streakCard(page)).toContainText("5 workouts in a row");
  await shot(page, "stale");
  await page.unroute("**/api/v1/home");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Could not refresh.")).toBeHidden();

  await context.setOffline(true);
  await expect(page.getByText("You are offline. We will try again when you are back.")).toBeVisible();
  await expect(streakCard(page)).toContainText("5 workouts in a row");
  await shot(page, "offline");
  const refreshed = page.waitForResponse("**/api/v1/home");
  await context.setOffline(false);
  expect((await refreshed).ok()).toBe(true);
});

test("refreshes every 60 seconds while visible, and not while hidden", async ({ page }) => {
  await signIn(page, "sample_beginner");
  let count = 0;
  page.on("request", (request) => void (request.url().endsWith("/api/v1/home") && count++));
  await page.clock.install();
  await page.goto("/app/home");
  await expect(page.getByText("Hi Asha")).toBeVisible();
  const first = count;
  await page.clock.runFor(61_000);
  await expect.poll(() => count).toBe(first + 1);
  await page.evaluate(() => Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }));
  await page.clock.runFor(180_000);
  expect(count).toBe(first + 1);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => count).toBe(first + 2);
});

test("fits the screen at twice the text size", async ({ page }) => {
  await signIn(page, "sample_beginner");
  await page.goto("/app/home");
  await expect(page.getByText("Hi Asha")).toBeVisible();
  await page.addStyleTag({ content: "html { font-size: 200% !important }" });
  await shot(page, "200");
  expect(await fits(page)).toBe(true);
  // A card hides what sticks out, so the page itself can fit while words are cut off.
  const cut = await page.locator("main section").evaluateAll((cards) =>
    cards.flatMap((card) =>
      [...card.querySelectorAll("h1 span, p, li > *, button")]
        .filter((part) => part.getBoundingClientRect().right > card.getBoundingClientRect().right + 1)
        .map((part) => part.textContent),
    ),
  );
  expect(cut).toEqual([]);
  await page.getByRole("button", { name: "Change time" }).click();
  expect(await fits(page)).toBe(true);
});

/** Words that a line break cuts in two. */
const brokenWords = (page: Page) => page.locator("main").evaluate((main) => {
  const broken: string[] = [];
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (const { 0: word, index } of node.textContent!.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) broken.push(word);
    }
  }
  return broken;
});

for (const [width, size] of [[320, 100], [360, 115]] as const) {
  test(`breaks no word at ${width} px and ${size}% text`, async ({ page }) => {
    await signIn(page, "sample_beginner");
    await page.setViewportSize({ width, height: 740 });
    await page.goto("/app/home");
    await expect(page.getByText("Hi Asha")).toBeVisible();
    await page.addStyleTag({ content: `html { font-size: ${size}% !important }` });
    expect(await brokenWords(page)).toEqual([]);
    expect(await fits(page)).toBe(true);
    await shot(page, `narrow-${width}`);
  });
}

for (const letter of ["m", "மா"]) {
  test(`a name of 40 letters, such as ${letter}, stays on the page`, async ({ page }) => {
    await signIn(page, "sample_beginner");
    const displayName = letter.repeat(40 / letter.length);
    await changeHome(page, () => ({ displayName }));
    await page.goto("/app/home");
    await expect(page.getByText(displayName)).toBeVisible();
    expect(await fits(page)).toBe(true);
    await shot(page, "name");
  });
}

for (const [name, open, save] of [["Change time", "Change time", "Save"], ["Skip", "Skip", "Skip it"]] as const) {
  test(`${name}: the sheet stays while it saves, so that a failure is seen`, async ({ page }) => {
    await signIn(page, "sample_beginner");
    await page.goto("/app/home");
    let fail = () => {};
    const held = new Promise<void>((resolve) => (fail = resolve));
    let count = 0;
    await page.route("**/decision", async (route) => {
      count++;
      await held;
      await route.abort();
    }, { times: 1 });
    await page.getByRole("button", { name: open, exact: true }).click();
    const dialog = page.getByRole("dialog");
    if (name === "Change time") {
      await dialog.getByRole("radio", { name: "Tomorrow" }).check();
      await dialog.getByLabel("Time").fill("18:30");
    }
    await dialog.getByRole("button", { name: save }).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => count).toBe(1);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect(dialog.getByRole("button", { name: "Close" })).toBeDisabled();
    await page.goBack();
    await page.goBack();
    await expect(dialog).toBeVisible();
    fail();
    await expect(dialog.getByText("We could not connect.")).toBeVisible();
    // The keyboard is still where it was, and the second try works.
    await expect(dialog.getByRole("button", { name: save })).toBeFocused();
    expect(count).toBe(1);
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: open, exact: true })).toBeFocused();
    await expect(page).toHaveURL(/\/app\/home$/);

    // Closing works again, by Back too.
    await page.getByRole("button", { name: open, exact: true }).click();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/app\/home$/);
  });

  test(`${name}: a workout closed elsewhere offers nothing that cannot work`, async ({ page }) => {
    const { next } = await signIn(page, "sample_beginner");
    await page.goto("/app/home");
    await page.getByRole("button", { name: open, exact: true }).click();
    const headers = { origin: test.info().project.use.baseURL! };
    await page.context().request.post(`/api/v1/workouts/${next!.id}/decision`, { data: { action: "skip" }, headers });
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: save }).click();
    await expect(dialog.getByText(/already closed/)).toBeVisible();
    await expect(dialog.getByRole("button")).toHaveText(["", "Okay"]);
    await expect(dialog.getByRole("button", { name: "Okay" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
  });
}

test("the keyboard goes on where the page changed", async ({ page }) => {
  await signIn(page, "sample_beginner");
  await page.route("**/api/v1/home", (route) => route.fulfill({ status: 500, body: "" }), { times: 1 });
  await page.goto("/app/home");
  await page.getByRole("button", { name: "Try again" }).press("Enter");
  await expect(page.getByText("Hi Asha")).toBeVisible();
  await expect(page.locator("main")).toBeFocused();

  // The offer after a time that has passed is the next thing to press.
  await page.getByRole("button", { name: "Change time" }).press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Today" }).check();
  await dialog.getByLabel("Time").fill("00:00");
  await dialog.getByRole("button", { name: "Save" }).press("Enter");
  await expect(dialog.getByRole("button", { name: /^(Today|Tomorrow) at 12:00/ })).toBeFocused();
});

test("“Setting up…” does not stay over home", async ({ page }) => {
  await page.context().request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: { origin: test.info().project.use.baseURL! } });
  await page.goto("/login");
  await page.getByRole("button", { name: /Asha/ }).first().click();
  await expect(page.getByText("Hi Asha")).toBeVisible();
  await expect(page.getByText("Setting up…")).toHaveCount(0, { timeout: 500 });
});
