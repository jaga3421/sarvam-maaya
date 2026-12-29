import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "./test";
import type { CallCard, HomeView } from "@/contracts/calls";
import { expectReachable, largeText, SMALL } from "./layout";

test.describe.configure({ timeout: 90_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

const origin = () => ({ origin: test.info().project.use.baseURL! });
async function send<T>(page: Page, path: string, data: unknown): Promise<T> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: origin() });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return (await response.text().then((text) => (text ? JSON.parse(text) : null))) as T;
}
const read = async <T>(page: Page, path: string): Promise<T> => (await page.context().request.get(`/api/v1${path}`)).json() as Promise<T>;

async function signIn(page: Page, persona = "sample_beginner"): Promise<HomeView> {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona });
  await send(page, "/consents", { kind: "calls", granted: true });
  return read(page, "/home");
}
/** The coach rings now, through the real ring service. */
async function ring(page: Page): Promise<string> {
  const { call } = await send<{ call: CallCard }>(page, "/calls", { kind: "pre_workout", delaySeconds: 0 });
  await expect.poll(async () => (await read<HomeView>(page, "/home")).activeCall?.state).toBe("ringing");
  return call.id;
}
/** A done workout. Its second call rings by itself 10 seconds later. */
async function logToday(page: Page): Promise<void> {
  let { next, upcoming } = await read<HomeView>(page, "/home");
  // Late in the evening the sample person's workout is already tomorrow's, and cannot be logged yet.
  if (!next!.when.startsWith("today")) {
    ({ home: { next, upcoming } } = await send<{ home: HomeView }>(page, `/workouts/${next!.id}/decision`, { action: "move", to: { inMinutes: 5 } }));
  }
  // Late on a Saturday the week that follows has no push-ups, and then there is no new target to show.
  if (!upcoming.some(({ moves }) => moves.some(({ name }) => name === "Knee push-up"))) {
    await send(page, `/workouts/${upcoming.at(-1)!.id}/type`, { type: "calisthenics" });
  }
  await send(page, `/workouts/${next!.id}/log`, { entries: [{ exerciseId: "push_up", variant: "knee", sets: [{ reps: 10 }, { reps: 10 }] }], source: "typed" });
}
const noSound = (page: Page) => page.route("**/speech", (route) => route.fulfill({ status: 502, body: "" }));
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${process.env.SHOTS}/live-${name}-${page.viewportSize()!.width}.png` });
}
/**
 * Keeps every line the coach says from now on. With the short sound of the tests a line can be gone within half a
 * second, which is too quick to look for it on the page.
 */
async function linesOf(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const lines: string[] = [];
    const look = () => {
      const line = document.querySelector("[role=log] p[tabindex]")?.textContent;
      if (line && line !== lines.at(-1)) lines.push(line);
    };
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true });
    Object.assign(window, { coachLines: lines });
  });
  return () => page.evaluate(() => (window as unknown as { coachLines: string[] }).coachLines);
}
/** Presses a button the way someone without a pointer does. */
async function press(page: Page, name: string) {
  for (let i = 0; i < 25; i++) {
    if (await button(page, name).evaluate((element) => element === document.activeElement)) return page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
  }
  throw new Error(`${name} cannot be reached by keyboard`);
}

for (const [way, act] of [["tap", (page: Page, name: string) => button(page, name).click()], ["keyboard", press]] as const) {
  for (const sound of ["with sound", "without sound"] as const) {
    test(`the first call by ${way}, ${sound}`, async ({ page }) => {
      await signIn(page);
      const id = await ring(page);
      if (sound === "without sound") await noSound(page);
      const spoken: number[] = [];
      page.on("response", (response) => void (response.url().endsWith("/speech") && spoken.push(response.status())));
      const finishes: string[] = [];
      page.on("request", (request) => void (request.url().endsWith("/finish") && finishes.push(request.url())));
      await page.goto(`/app/live?call=${id}`);
      const [address, length] = await page.evaluate(() => [location.href, history.length]);

      await expect(heading(page, "Maaya is calling")).toBeVisible();
      await page.evaluate(() => {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(window, { wasAsked: true }));
      });
      await expect(page.getByText(/^Before your workout, to/)).toBeVisible();
      // A scripted call never listens, so nobody is asked.
      await expect(page.getByText("Uses your microphone.")).toBeHidden();
      const lines = await linesOf(page);
      await act(page, "Answer");
      await expect(button(page, "Yes, that works")).toBeVisible({ timeout: 20_000 });
      await shot(page, `question-${sound.replace(" ", "-")}`);
      await act(page, "Yes, that works");
      await expect(heading(page, "Call ended")).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(/^Workout: to/)).toBeVisible();
      const said = await lines();
      expect(said[0]).toContain("Hi Asha, this is Maaya, your AI gym buddy.");
      // Nothing about form before a workout, although an older one had push-ups that were not deep enough.
      expect(said.join(" ")).not.toMatch(/work on|chest/i);
      expect(said.at(-1)).toMatch(/^Done, it is saved\.( .*)? See you then!$/);

      expect(await page.evaluate(() => [location.href, history.length])).toEqual([address, length]);
      expect(finishes).toHaveLength(1);
      expect(await page.evaluate(() => "wasAsked" in window)).toBe(false);
      // One for each line the call can say, loaded at the start: four of this talk, "moved" and "skip".
      expect(spoken.length).toBe(6);
      expect(new Set(spoken)).toEqual(new Set([sound === "with sound" ? 200 : 502]));
      const { call } = await read<{ call: CallCard }>(page, `/calls/${id}`);
      expect(call).toMatchObject({ state: "completed", workout: { state: "confirmed" } });
      await page.getByRole("link", { name: "Home" }).click();
      await expect(page).toHaveURL(/\/app\/home$/);
    });

    test(`the second call by ${way}, ${sound}`, async ({ page }) => {
      await signIn(page);
      await logToday(page);
      if (sound === "without sound") await noSound(page);
      await page.goto("/app/live");
      const address = page.url();
      // No reload: the page finds the ring by itself.
      await expect(heading(page, "Maaya is calling")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText("After your workout", { exact: true })).toBeVisible();
      await expect(button(page, "Tomorrow")).toBeHidden();
      const lines = await linesOf(page);
      await act(page, "Answer");
      await expect(button(page, "Hard")).toBeVisible({ timeout: 20_000 });
      await act(page, "Hard");
      // What comes next stays until the person says bye.
      await expect(page.getByText(/^Next one is /)).toBeVisible();
      await act(page, "Okay, bye");
      await expect(heading(page, "Call ended")).toBeVisible({ timeout: 25_000 });
      const said = await lines();
      expect(said[0]).toContain("Well done, Asha. Workout finished.");
      expect(said).toContainEqual(expect.stringMatching(/^Next one is /));
      await expect(page.getByText(/^Next workout: /)).toBeVisible();
      expect(page.url()).toBe(address);
    });
  }
}

test("later today changes the time on home, and a past time makes an offer", async ({ page }) => {
  await signIn(page);
  await noSound(page);
  const id = await ring(page);
  await page.goto("/app/home");
  // One tap opens the page of the call and answers it.
  await page.getByRole("link", { name: "Answer" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/live\\?call=${id}$`));
  const address = page.url();
  await button(page, "Later today").click({ timeout: 30_000 });
  const sheet = page.getByRole("dialog");
  // Closed without an answer: the question stays.
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(button(page, "Later today")).toBeEnabled();
  await button(page, "Later today").click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByText("Choose a time.")).toBeVisible();
  // Midnight today has always passed. The offer is noon today, or midnight tomorrow once noon has passed too.
  await sheet.getByLabel("New time today").fill("00:00");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByText("That time has already passed.")).toBeVisible();
  await shot(page, "time");
  const offer = sheet.getByRole("button", { name: /^(Today at 12:00 PM|Tomorrow at 12:00 AM)$/ });
  const when = (await offer.innerText()).replace(/^T/, "t");
  await offer.click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText(`Moved to ${when}`)).toBeVisible();
  await shot(page, "moved");
  await expect(heading(page, "Call ended")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(`Workout: ${when}`)).toBeVisible();
  await shot(page, "ended");
  expect(page.url()).toBe(address);
  await page.getByRole("link", { name: "Home" }).click();
  // Today at noon is the title of the card. Tomorrow at midnight is the next workout, on a day without one.
  await expect(page.getByRole("main").getByText(/12:00 [AP]M/).first()).toBeVisible();
});

test("later says when the coach rings again, if a timer does that", async ({ page }) => {
  await signIn(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await page.route("**/respond", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), ringsAt: "8:35 AM" } });
  });
  await button(page, "Later").click();
  await expect(page.getByText("Okay. I will call again at 8:35 AM.")).toBeVisible();
  await shot(page, "later-timer");
});

test("later and tomorrow on the ringing screen", async ({ page }) => {
  await signIn(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Later").click();
  await expect(page.getByText("Okay. Tap Call Maaya now when you are ready.")).toBeVisible();
  await shot(page, "later");
  // Asked for here, so it connects without another answer.
  await button(page, "Call Maaya now").click();
  await button(page, "End call").click({ timeout: 25_000 });
  await expect(heading(page, "Call ended")).toBeVisible({ timeout: 25_000 });
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Tomorrow").click();
  await expect(page.getByText(/^Your workout is now tomorrow at \d+:\d\d [AP]M\./)).toBeVisible();
});

test("a failed save keeps the question open, and a dropped page finishes the call", async ({ page }) => {
  await signIn(page);
  await noSound(page);
  const id = await ring(page);
  await page.goto(`/app/live?call=${id}`);
  await button(page, "Answer").click();
  await page.route("**/decision", (route) => route.abort(), { times: 1 });
  await button(page, "Not today").click({ timeout: 30_000 });
  await expect(page.getByRole("alert").filter({ hasText: "We could not connect." })).toBeVisible();
  await expect(button(page, "Yes, that works")).toBeEnabled();
  await page.goto("/app/home");
  await expect.poll(async () => (await read<{ call: CallCard }>(page, `/calls/${id}`)).call.state).toBe("completed");
});

test("going back during a call ends it, and the coach falls silent", async ({ page }) => {
  await page.addInitScript(() => {
    const real = AudioBufferSourceNode.prototype.start;
    Object.assign(window, { starts: 0 });
    AudioBufferSourceNode.prototype.start = function (...when) {
      (window as unknown as { starts: number }).starts++;
      return real.apply(this, when);
    };
  });
  const starts = () => page.evaluate(() => (window as unknown as { starts: number }).starts);
  await signIn(page);
  const id = await ring(page);
  await page.goto("/app/home");
  await page.getByRole("link", { name: "Answer" }).click();
  await expect.poll(starts).toBeGreaterThan(0);
  await page.goBack();
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  const before = await starts();
  await page.waitForTimeout(3_000);
  expect(await starts()).toBe(before);
  expect((await read<{ call: CallCard }>(page, `/calls/${id}`)).call.state).toBe("completed");
});

test("something hurts ends the call with the fixed words", async ({ page }) => {
  await signIn(page);
  await noSound(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Answer").click();
  await button(page, "Something hurts").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Continue" }).click();
  await expect(sheet.getByText("Choose yes or no.")).toBeVisible();
  await expect(sheet.getByRole("radio", { checked: true })).toHaveCount(0);
  await shot(page, "pain");
  await sheet.getByRole("radio", { name: "Knee" }).check();
  await sheet.getByRole("radio", { name: "No", exact: true }).check();
  await sheet.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("I have taken out the moves that load your knee.")).toBeVisible();
  await shot(page, "advice");
  const before = page.viewportSize()!;
  const enlarged = await largeText(page);
  for (const window of SMALL) {
    await page.setViewportSize(window);
    await expectReachable(page, `the advice, ${window.width} px, 200% text`);
    const lines = await page.getByRole("alert").filter({ hasText: "physiotherapist" }).evaluate((text) => {
      const range = document.createRange();
      const at = text.textContent!.indexOf("physiotherapist");
      range.setStart(text.firstChild!, at);
      range.setEnd(text.firstChild!, at + "physiotherapist".length);
      return range.getClientRects().length;
    });
    expect(lines, "the longest word stays whole").toBe(1);
    await shot(page, "advice-200");
  }
  await enlarged.evaluate((style) => (style as Element).remove());
  await page.setViewportSize(before);
  await button(page, "Stop for today").click();
  await expect(heading(page, "Call ended")).toBeVisible();
  await expect(page.getByText("Workout skipped.")).toBeVisible();
  const { next } = await read<HomeView>(page, "/home");
  expect(next!.moves.map((move) => move.name)).not.toContain("Squat");
});

test("urgent pain gives the number to dial, also with no connection", async ({ page }) => {
  await signIn(page);
  await noSound(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Answer").click();
  await button(page, "Something hurts").click();
  await page.route("**/pain", (route) => route.abort(), { times: 1 });
  await page.getByRole("dialog").getByRole("radio", { name: "Yes" }).check();
  await page.getByRole("dialog").getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("In India, dial 112.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Call 112" })).toHaveAttribute("href", "tel:112");
  await shot(page, "urgent");
  // Sent again by itself.
  await expect.poll(async () => (await read<HomeView>(page, "/home")).next?.when.startsWith("today"), { timeout: 15_000 }).not.toBe(true);
  await button(page, "Close").click();
  await expect(heading(page, "Call ended")).toBeVisible();
});

test("a tapped notification opens its call here, without a new address, and never breaks into a call", async ({ page }) => {
  await signIn(page);
  await noSound(page);
  const id = await ring(page);
  // Without its own look for a ring, only the notification can bring the call up.
  await page.route("**/calls/active", (route) => route.abort());
  await page.route("**/api/v1/live", (route) => route.fulfill({ json: { call: null, workout: null, show: "idle" } }), { times: 1 });
  await page.goto("/app/live");
  await expect(heading(page, "No call right now")).toBeVisible();
  const address = page.url();
  const tap = () => page.evaluate((path) => {
    navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "open", path } }));
  }, `/app/live?call=${id}`);
  await tap();
  await expect(heading(page, "Maaya is calling")).toBeVisible();
  // Its reply is slow, and the person answers first.
  await page.route((url) => url.pathname === "/api/v1/live", async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.fulfill({ response });
  });
  const reply = page.waitForResponse((response) => response.url().includes("/live?call="));
  await tap();
  await button(page, "Answer").click();
  await reply;
  await tap();
  await expect(button(page, "Yes, that works")).toBeVisible({ timeout: 30_000 });
  expect(page.url()).toBe(address);
});

test("missed, ended, taken elsewhere, and nothing at all", async ({ page, context }) => {
  await signIn(page);
  await page.goto("/app/live");
  await expect(heading(page, "No call right now")).toBeVisible();
  await shot(page, "idle");

  const id = await ring(page);
  await expect(heading(page, "Maaya is calling")).toBeVisible({ timeout: 10_000 });
  const other = await context.newPage();
  await other.goto(`/app/live?call=${id}`);
  await button(other, "Answer").click();
  await expect(other.getByText("Hi Asha, this is Maaya, your AI gym buddy.")).toBeVisible();
  await page.bringToFront();
  await expect(heading(page, "A call is already on.")).toBeVisible({ timeout: 10_000 });
  // It ends over there, and this window notices by itself.
  await button(other, "End call").click();
  await expect(heading(page, "This call has ended.")).toBeVisible({ timeout: 10_000 });

  const again = await ring(page);
  await expect(heading(page, "Maaya is calling")).toBeVisible({ timeout: 10_000 });
  await send(page, `/calls/${again}/answer`, { mic: "denied" });
  await expect(heading(page, "A call is already on.")).toBeVisible({ timeout: 10_000 });
  await button(page, "End that call").click();
  await expect(heading(page, "This call has ended.")).toBeVisible();
  await page.goto(`/app/live?call=${randomUUID()}`);
  await expect(heading(page, "No call right now")).toBeVisible();

  await page.route(`**/calls/${id}`, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { call: CallCard };
    await route.fulfill({ response, json: { ...body, call: { ...body.call, state: "missed" } } });
  });
  await page.goto(`/app/live?call=${id}`);
  await expect(heading(page, "You missed this call.")).toBeVisible();
  await expect(button(page, "Call Maaya now")).toBeVisible();
  await shot(page, "missed");
});

test("fits the screen at twice the text size", async ({ page }) => {
  await signIn(page);
  await noSound(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await page.addStyleTag({ content: "html { font-size: 200% !important }" });
  const fits = () => page.locator("main").evaluate((main) => main.scrollWidth <= main.clientWidth);
  expect(await fits()).toBe(true);
  await shot(page, "200-incoming");
  await button(page, "Answer").click();
  await expect(button(page, "Tomorrow")).toBeVisible({ timeout: 30_000 });
  expect(await fits()).toBe(true);
  await shot(page, "200-call");
});

test("the sheets of a call stay while they save", async ({ page }) => {
  await signIn(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Answer").click();
  let fail = () => {};
  const hold = async (path: string) => {
    const held = new Promise<void>((resolve) => (fail = resolve));
    await page.route(path, async (route) => {
      await held;
      await route.abort();
    }, { times: 1 });
  };
  const dialog = page.getByRole("dialog");
  await button(page, "Later today").click({ timeout: 30_000 });
  await hold("**/decision");
  await dialog.getByLabel("New time today").fill("23:55");
  await dialog.getByRole("button", { name: "Save" }).click();
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("button", { name: "Close" })).toBeDisabled();
  fail();
  await expect(dialog.getByText("We could not connect.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await button(page, "Something hurts").click();
  await hold("**/api/v1/pain");
  await dialog.getByRole("radio", { name: "Knee" }).check();
  await dialog.getByRole("radio", { name: "No", exact: true }).check();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("button", { name: "Close" })).toBeDisabled();
  fail();
  await expect(heading(page, "Take care of it")).toBeVisible();
});

test("a long name stays on the call screen", async ({ page }) => {
  await signIn(page);
  await noSound(page);
  await page.route("**/answer", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll("Hi Asha", `Hi ${"m".repeat(40)}`) });
  });
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Answer").click();
  await expect(page.getByText("m".repeat(40))).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await page.locator("main").evaluate((main) => main.scrollWidth <= main.clientWidth)).toBe(true);
  await shot(page, "name");
});

const NOT_SAVED = "This call and your answers are not saved yet.";
const stateOf = async (page: Page, id: string) => (await read<{ call: CallCard }>(page, `/calls/${id}`)).call.state;
const kept = (page: Page) => page.evaluate(() => localStorage.getItem("maaya.unsent"));

/** The second call, up to the bye. Gives its ID. */
async function sayHard(page: Page): Promise<string> {
  await signIn(page);
  await logToday(page);
  await noSound(page);
  await page.goto("/app/live");
  await expect(heading(page, "Maaya is calling")).toBeVisible({ timeout: 30_000 });
  const { activeCall } = await read<HomeView>(page, "/home");
  await button(page, "Answer").click();
  await button(page, "Hard").click({ timeout: 30_000 });
  await button(page, "Okay, bye").click();
  return activeCall!.id;
}

test("the end of a call that failed at first is sent again when the person taps Home", async ({ page }) => {
  const id = await sayHard(page);
  await page.route("**/finish", (route) => route.abort(), { times: 1 });
  await expect(heading(page, "Call ended")).toBeVisible({ timeout: 25_000 });
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await expect.poll(() => stateOf(page, id)).toBe("completed");
  await expect.poll(() => kept(page)).toBeNull();
});

test("the end of a call without a connection says so and is saved when it is back", async ({ page, context }) => {
  const id = await sayHard(page);
  await context.setOffline(true);
  await expect(heading(page, "Call ended")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText(NOT_SAVED)).toBeVisible();
  await shot(page, "not-saved");
  // Only the chosen answer may stay in the browser.
  expect(JSON.parse((await kept(page))!)).toEqual([
    { owner: expect.any(String), callId: id, body: { by: "coach", seconds: expect.any(Number), outcome: { felt: "hard", source: "taps" } } },
  ]);
  await page.waitForTimeout(15_000);
  const saved = page.waitForResponse((response) => response.url().endsWith("/finish") && response.ok());
  await context.setOffline(false);
  expect((await saved).request().postDataJSON()).toMatchObject({ outcome: { felt: "hard" } });
  await expect(page.getByText(NOT_SAVED)).toBeHidden();
  await expect(page.getByText(/^Next workout: /)).toBeVisible();
  await expect(page.getByText(/^Next time: Knee push-up, 2 × \d+$/)).toBeVisible();
  await shot(page, "after-second");
  expect(await stateOf(page, id)).toBe("completed");
  expect(await kept(page)).toBeNull();
});

test("an unsent end waits for the next page, but never for the next person", async ({ page }) => {
  const id = await sayHard(page);
  const tried: string[] = [];
  await page.route("**/finish", (route) => {
    tried.push(route.request().url());
    return route.abort();
  });
  await expect(page.getByText(NOT_SAVED)).toBeVisible({ timeout: 30_000 });
  await page.goto("/app/home");
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  expect(await kept(page)).not.toBeNull();
  await page.unroute("**/finish");
  await page.reload();
  await expect.poll(() => stateOf(page, id)).toBe("completed");

  await page.evaluate((callId) => localStorage.setItem("maaya.unsent", JSON.stringify([
    { owner: "somebody-else", callId, body: { by: "coach", seconds: 9, outcome: { felt: "easy", source: "taps" } } },
  ])), id);
  const sent: string[] = [];
  page.on("request", (request) => void (request.url().endsWith("/finish") && sent.push(request.url())));
  await page.reload();
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await expect.poll(() => kept(page)).toBeNull();
  await page.waitForTimeout(1_000);
  expect(sent).toEqual([]);
});

test("an urgent report made offline is sent with the end of the call, and nobody is invited to train", async ({ page, context }) => {
  await signIn(page);
  await noSound(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Answer").click();
  const sent: string[] = [];
  page.on("requestfinished", (request) => void (/\/(pain|finish)$/.test(request.url()) && sent.push(request.url().split("/").pop()!)));
  await expect(page.getByText("Hi Asha, this is Maaya, your AI gym buddy.")).toBeVisible();
  await context.setOffline(true);
  await button(page, "Something hurts").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio", { name: "Yes" }).check();
  await sheet.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("In India, dial 112.")).toBeVisible();
  await button(page, "Close").click();
  await expect(heading(page, "Call ended")).toBeVisible();
  await expect(page.getByText("Your workout is stopped. Rest now, and do not train today.")).toBeVisible();
  await expect(page.getByText(NOT_SAVED)).toBeVisible();
  await expect(page.getByText(/^Workout: /)).toBeHidden();
  await expect(button(page, "Start workout")).toBeHidden();
  await shot(page, "stopped");
  expect(await kept(page)).not.toContain("pain");
  await context.setOffline(false);
  await expect(page.getByText(NOT_SAVED)).toBeHidden({ timeout: 15_000 });
  await expect(page.getByText("Your workout is stopped. Rest now, and do not train today.")).toBeVisible();
  expect((await read<HomeView>(page, "/home")).restUntil).toMatch(/^tomorrow at /);
  // The report waits for nothing else, so either can arrive first. Both orders come to the same: tests/domain/answered.test.ts.
  await expect.poll(() => [...sent].sort()).toEqual(["finish", "pain"]);
});

test("the questions about pain stay when the time of the call is up", async ({ page }) => {
  await page.clock.install();
  await signIn(page);
  await noSound(page);
  const id = await ring(page);
  await page.goto(`/app/live?call=${id}`);
  await button(page, "Answer").click();
  await expect(button(page, "Yes, that works")).toBeVisible({ timeout: 30_000 });
  await button(page, "Something hurts").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio", { name: "Knee" }).check();
  await page.clock.fastForward(180_000);
  await expect.poll(() => stateOf(page, id)).toBe("completed");
  await expect(page.locator("h1")).toHaveText("Call ended");
  await expect(sheet.getByRole("radio", { name: "Knee" })).toBeChecked();
  await shot(page, "pain-after");
  await sheet.getByRole("radio", { name: "No", exact: true }).check();
  await sheet.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("I have taken out the moves that load your knee.")).toBeVisible();
  await button(page, "Stop for today").click();
  await expect(page.getByText("Workout skipped.")).toBeVisible();
});

test("tomorrow in the call says what happened to another workout", async ({ page }) => {
  await signIn(page);
  await noSound(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Answer").click();
  await page.route("**/decision", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), shifted: undefined, dropped: true } });
  });
  await button(page, "Tomorrow").click({ timeout: 30_000 });
  const words = page.getByText(/^Your workout is now tomorrow at \d+:\d\d [AP]M\. Maaya calls you tomorrow at \d+:\d\d [AP]M\. No other day was free for .*’s workout, so that one is skipped\.$/);
  await expect(words).toBeVisible();
  await shot(page, "made-room");
  await expect(heading(page, "Call ended")).toBeVisible({ timeout: 25_000 });
  await expect(words).toBeVisible();
});

test("a late look for a ring does not bring it back after Later", async ({ page }) => {
  await signIn(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await expect(heading(page, "Maaya is calling")).toBeVisible();
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  let asked = () => {};
  const wasAsked = new Promise<void>((resolve) => (asked = resolve));
  await page.route("**/calls/active", async (route) => {
    const response = await route.fetch();
    asked();
    await held;
    await route.fulfill({ response });
  }, { times: 1 });
  await wasAsked;
  await button(page, "Later").click();
  await expect(page.getByText("Okay. Tap Call Maaya now when you are ready.")).toBeVisible();
  const late = page.waitForResponse("**/calls/active");
  answer();
  await late;
  await page.waitForTimeout(500);
  // Asked once, because the next look a few seconds later would take a wrong ring away again.
  expect(await heading(page, "Maaya is calling").count()).toBe(0);
  expect(await page.getByText("Okay. Tap Call Maaya now when you are ready.").count()).toBe(1);
});

test("a double tap on End call does not leave the page, and a closed sheet gives the focus back", async ({ page }) => {
  await signIn(page);
  await noSound(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Answer").click();
  await expect(button(page, "Later today")).toBeVisible({ timeout: 30_000 });
  for (const name of ["Later today", "Something hurts"]) {
    await button(page, name).click();
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(button(page, name)).toBeFocused();
  }
  await button(page, "End call").click();
  // By place, because a click by name would wait until the link takes taps.
  const box = (await page.getByRole("link", { name: "Home" }).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(700);
  await expect(heading(page, "Call ended")).toBeVisible();
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(/\/app\/home$/);
});

test("a full storage does not keep an urgent report or the end of the call from being sent", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await signIn(page);
  await noSound(page);
  const id = await ring(page);
  await page.goto(`/app/live?call=${id}`);
  await button(page, "Answer").click();
  await button(page, "Something hurts").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio", { name: "Yes" }).check();
  await sheet.getByRole("button", { name: "Continue" }).click();
  await button(page, "Close").click();
  await expect.poll(async () => (await read<HomeView>(page, "/home")).restUntil).toMatch(/^tomorrow at /);
  await expect.poll(() => stateOf(page, id)).toBe("completed");
});

test("a new person in another tab stops what this tab still wants to send", async ({ page, context }) => {
  await sayHard(page);
  await page.route("**/finish", (route) => route.abort());
  await expect(page.getByText(NOT_SAVED)).toBeVisible({ timeout: 30_000 });
  const other = await context.newPage();
  await send(other, "/session", { persona: "sample_beginner" });
  // The new session is there, but this tab does not know it yet. The server refuses what is meant for the other person.
  await page.evaluate(() => localStorage.removeItem("maaya.person"));
  await page.unroute("**/finish");
  const refused = await page.waitForResponse((response) => response.url().endsWith("/finish"), { timeout: 20_000 });
  expect(refused.status()).toBe(403);
  await expect(page.getByText("This call and your answers could not be saved.")).toBeVisible();
});

test("a tab knows the new person as soon as the other tab shows home", async ({ page, context }) => {
  await sayHard(page);
  await page.route("**/finish", (route) => route.abort());
  await expect(page.getByText(NOT_SAVED)).toBeVisible({ timeout: 30_000 });
  const other = await context.newPage();
  await send(other, "/session", { persona: "sample_beginner" });
  await other.goto("/app/home");
  await expect(other.getByText("Welcome Asha")).toBeVisible();
  const sent: string[] = [];
  page.on("request", (request) => void (request.url().endsWith("/finish") && sent.push(request.url())));
  await page.unroute("**/finish");
  await expect(page.getByText("This call and your answers could not be saved.")).toBeVisible({ timeout: 20_000 });
  expect(sent).toEqual([]);
  expect(await kept(page)).toBeNull();
});

test("the advice does not wait for a server that never answers", async ({ page }) => {
  await signIn(page);
  await noSound(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Answer").click();
  await page.route("**/api/v1/pain", () => {});
  await button(page, "Something hurts").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio", { name: "Knee" }).check();
  await sheet.getByRole("radio", { name: "No", exact: true }).check();
  await sheet.getByRole("button", { name: "Continue" }).click();
  await expect(heading(page, "Take care of it")).toBeVisible({ timeout: 6_000 });
});
