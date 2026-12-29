import { randomUUID } from "node:crypto";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { TalkHeard, TalkReply, TalkRequest } from "@/contracts/talk";
import { toWav } from "@/domain/commands";
import { expectReachable, largeText, SMALL } from "./layout";
import { expect, type Page, test } from "./test";

// Chrome plays a beep as the microphone, so nobody's voice is recorded.
test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });
test.describe.configure({ timeout: 60_000 });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  await context.addInitScript(() => {
    const all: MediaStream[] = [];
    const clips: AudioBufferSourceNode[] = [];
    const playing = { now: 0 };
    Object.assign(window, { microphones: all, playing });
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (wanted) => {
      const refuse = sessionStorage.getItem("refuse");
      if (refuse) throw new DOMException("no", refuse);
      const stream = await open(wanted);
      all.push(stream);
      return stream;
    };
    const { start, stop } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...when) {
      clips.push(this);
      playing.now++;
      return start.apply(this, when);
    };
    AudioBufferSourceNode.prototype.stop = function (...when) {
      if (clips.includes(this)) playing.now--;
      return stop.apply(this, when);
    };
  });
});
const microphonesOn = (page: Page) => page.evaluate(() =>
  (window as unknown as { microphones: MediaStream[] }).microphones.filter((one) => one.getTracks().some(({ readyState }) => readyState === "live")).length);
const playing = (page: Page) => page.evaluate(() => (window as unknown as { playing: { now: number } }).playing.now);

async function send<T>(page: Page, path: string, data: unknown): Promise<T> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: { origin: test.info().project.use.baseURL! } });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return (await response.text().then((text) => (text ? JSON.parse(text) : null))) as T;
}
/** Signs in as the person with a workout, which is moved to today when it is not. */
async function open(page: Page, address = "/app/talk"): Promise<HomeView> {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona: "sample_beginner" });
  let home = (await (await page.context().request.get("/api/v1/home")).json()) as HomeView;
  if (!home.next!.when.startsWith("today")) {
    ({ home } = await send<{ home: HomeView }>(page, `/workouts/${home.next!.id}/decision`, { action: "move", to: { inMinutes: 5 } }));
  }
  await page.goto(address);
  await expect(bubbles(page).first()).toBeVisible();
  return home;
}

const bubbles = (page: Page) => page.getByRole("log").locator(":scope > div");
const mic = (page: Page) => page.getByRole("button", { name: "Talk", exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const line = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/talk-${name}-${page.viewportSize()!.width}.png` });
};

/** Plays the server: the words of each recording, and her answers. Gives what was asked. */
async function play(page: Page, words: string[], replies: Partial<TalkReply>[]): Promise<TalkRequest[]> {
  const asked: TalkRequest[] = [];
  let [heard, told] = [0, 0];
  await page.route(/\/talk\/hear/, (route) => route.fulfill({ json: { words: words[heard++] ?? "", draft: null, workoutId: null } satisfies TalkHeard }));
  await page.route(/\/api\/v1\/talk$/, (route) => {
    asked.push(route.request().postDataJSON() as TalkRequest);
    return route.fulfill({ json: { say: "Good.", line: null, askPain: null, propose: null, ...replies[told++] } satisfies TalkReply });
  });
  await page.route(/\/talk\/speech/, (route) => route.fulfill({ contentType: "audio/wav", body: Buffer.from(toWav(new Float32Array(16_000 * 20))) }));
  return asked;
}
async function say(page: Page) {
  // The page ignores the second tap of a double tap.
  await page.waitForTimeout(650);
  // In a conversation she listens already.
  if (!(await line(page, "Talk now").isVisible())) await mic(page).click();
  await expect(line(page, "Talk now")).toBeVisible();
  await page.waitForTimeout(650);
  await mic(page).click();
}
const spoken = (say: string): Partial<TalkReply> => ({ say, line: { display: say, speech: say, lang: "en-IN", sig: "x" } });

test("two turns in a row, with her voice, and a reload forgets them", async ({ page }) => {
  const asked = await play(page, ["Is today hard?", "Thank you"], [spoken("No, it is an easy day."), {}]);
  const home = await open(page);
  await expect(bubbles(page)).toHaveText([new RegExp(`Hi ${home.displayName}\\. What do you want to talk about\\?`)]);
  await shot(page, "start");
  expect(await microphonesOn(page)).toBe(0);
  await page.waitForTimeout(650);
  await mic(page).click();
  await expect(mic(page)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => microphonesOn(page)).toBe(1);
  await expect(line(page, "Talk now")).toBeVisible();
  await shot(page, "recording");
  await page.waitForTimeout(650);
  await mic(page).click();
  await expect(bubbles(page)).toHaveCount(3);
  await expect(bubbles(page).nth(1)).toContainText("Is today hard?");
  await expect(bubbles(page).nth(2)).toContainText("No, it is an easy day.");
  expect(await microphonesOn(page)).toBe(0);
  await expect(line(page, "Maaya is talking")).toBeVisible();
  await expect.poll(() => playing(page)).toBe(1);
  await shot(page, "speaking");

  // A tap stops her and records at once.
  await say(page);
  expect(await playing(page)).toBe(0);
  await expect(bubbles(page)).toHaveCount(5);
  // She listens again by herself, and there is no line to type in until it ends.
  await expect(line(page, "Talk now")).toBeVisible();
  await expect(page.getByText("You are talking to Maaya")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Type to Maaya" })).toHaveCount(0);
  await button(page, "End").click();
  await expect(line(page, "Tap the microphone to talk, or type")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Type to Maaya" })).toBeVisible();
  await expect.poll(() => microphonesOn(page)).toBe(0);
  expect(asked[0]).toMatchObject({ words: "Is today hard?", painAsked: false, log: null, workoutId: null });
  expect(asked[1]!.history.map(({ who }) => who)).toEqual(["maaya", "you", "maaya"]);

  await page.reload();
  await expect(bubbles(page)).toHaveCount(1);
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/app\/home$/);
});

test("her sound stops with its button and stays off with the switch", async ({ page }) => {
  await play(page, ["Hello", "Hello again"], [spoken("Hi there."), spoken("Hi again.")]);
  await open(page);
  await say(page);
  await expect.poll(() => playing(page)).toBe(1);
  await button(page, "End").click();
  expect(await playing(page)).toBe(0);
  await expect(line(page, "Tap the microphone to talk, or type")).toBeVisible();
  await expect(mic(page)).toBeFocused();
  await button(page, "Sound on").click();
  await say(page);
  await expect(bubbles(page).last()).toContainText("Hi again.");
  await expect(line(page, "Talk now")).toBeVisible();
  expect(await playing(page)).toBe(0);
});

test("a chip acts like spoken words", async ({ page }) => {
  const asked = await play(page, [], [{ say: "Squats today." }]);
  await open(page);
  await button(page, "What do I do today?").click();
  await expect(bubbles(page).last()).toContainText("Squats today.");
  expect(asked[0]!.words).toBe("What do I do today?");
  // They are there again for the next question.
  await expect(button(page, "Log my workout")).toBeVisible();
});

test("a typed line goes the same way as a spoken one, also about pain", async ({ page }) => {
  const asked = await play(page, [], [{ say: "Which time is good for you?" }, { say: "Did something hurt?", askPain: "knee" }, { say: "Good that nothing hurts." }]);
  await open(page);
  const field = page.getByRole("textbox", { name: "Type to Maaya" });
  await expect(button(page, "Send")).toBeDisabled();
  await button(page, "Change my time").click();
  await expect(bubbles(page).last()).toContainText("Which time is good for you?");
  await field.fill("  At 7 my knee hurts ");
  await field.press("Enter");
  await expect(field).toHaveValue("");
  await expect(page.getByRole("dialog", { name: "Did something hurt?" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, "Log my workout")).toHaveCount(0);
  await field.fill("No, nothing hurts");
  await button(page, "Send").click();
  await expect(bubbles(page).last()).toContainText("Good that nothing hurts.");
  expect(asked.map(({ words, painAsked }) => [words, painAsked])).toEqual([["Change my time", false], ["At 7 my knee hurts", false], ["At 7 my knee hurts", true]]);
  expect(asked[1]!.history).toHaveLength(3);
  expect(await microphonesOn(page)).toBe(0);
});

test("the line to type in stays in view above an open keyboard", async ({ page }) => {
  await open(page, "/app/talk?log=today");
  const field = page.getByRole("textbox", { name: "Type to Maaya" });
  await field.click();
  // What a keyboard leaves of a small phone.
  await page.setViewportSize({ width: 360, height: 400 });
  await field.scrollIntoViewIfNeeded();
  await field.fill("squats 10, 10, 8");
  await expect(field).toBeInViewport({ ratio: 1 });
  await expect(button(page, "Send")).toBeInViewport({ ratio: 1 });
  await shot(page, "keyboard");
});

test("nothing heard, no connection, and the limit of the day", async ({ page }) => {
  const asked = await play(page, ["", "Hello"], []);
  await open(page);
  await say(page);
  await expect(bubbles(page).last()).toContainText("I did not hear you. Please say it again.");

  await page.route(/\/api\/v1\/talk$/, (route) => route.abort("internetdisconnected"), { times: 1 });
  await say(page);
  await expect(line(page, "No connection.")).toBeVisible();
  await shot(page, "offline");
  await button(page, "Try again").click();
  await expect(bubbles(page).last()).toContainText("Good.");
  expect(asked).toHaveLength(1);
  await expect(bubbles(page).filter({ hasText: "Hello" })).toHaveCount(1);

  await page.route(/\/talk\/hear/, (route) => route.fulfill({ status: 429, json: { error: { code: "RATE_LIMITED", message: "x", retryable: false } } }));
  await say(page);
  await expect(line(page, "That was all for today. You can type your sets.")).toBeVisible();
  await expect(mic(page)).toBeDisabled();
  await expect(page.getByRole("link", { name: "Type my sets" })).toHaveAttribute("href", "/app/live?log=1");
});

test("without a microphone it says so, and a hidden page turns it off", async ({ page }) => {
  let sent = 0;
  await page.route(/\/talk\/hear/, (route) => {
    sent++;
    return route.abort();
  });
  await open(page);
  await page.waitForTimeout(650);
  await mic(page).click();
  await expect.poll(() => microphonesOn(page)).toBe(1);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => microphonesOn(page)).toBe(0);
  await expect(line(page, "Tap the microphone to talk, or type")).toBeVisible();
  expect(sent).toBe(0);
  await page.evaluate(() => sessionStorage.setItem("refuse", "NotAllowedError"));
  await page.waitForTimeout(650);
  await mic(page).click();
  await expect(line(page, "Microphone is off. You can type, or turn it on in your browser.")).toBeVisible();
  // Another reason has other words, and the button works again without a reload.
  await page.evaluate(() => sessionStorage.setItem("refuse", "NotFoundError"));
  await page.waitForTimeout(650);
  await mic(page).click();
  await expect(line(page, "We found no microphone.")).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem("refuse", "NotReadableError"));
  await button(page, "Try again").click();
  await expect(line(page, "Maybe another app uses it.")).toBeVisible();
  await page.evaluate(() => sessionStorage.removeItem("refuse"));
  await page.waitForTimeout(650);
  await mic(page).click();
  await expect(line(page, "Talk now")).toBeVisible();
  expect(await microphonesOn(page)).toBe(1);
});

test("a late greeting leaves the one recording alone", async ({ page }) => {
  await play(page, ["Hello"], []);
  await open(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/home", async (route) => {
    await held;
    await route.continue();
  });
  await page.reload();
  await mic(page).click();
  await expect(line(page, "Talk now")).toBeVisible();
  release();
  await expect(bubbles(page).first()).toContainText("What do you want to talk about?");
  await expect(line(page, "Talk now")).toBeVisible();
  await expect(mic(page)).toHaveAttribute("aria-pressed", "true");
  expect(await microphonesOn(page)).toBe(1);
  await page.waitForTimeout(650);
  await mic(page).click();
  await expect(bubbles(page).last()).toContainText("Good.");
  await button(page, "End").click();
  await expect.poll(() => microphonesOn(page)).toBe(0);
});

test("a workout of yesterday that does not load can be tried again", async ({ page }) => {
  const home = await open(page);
  // The person of the other tests has saved yesterday, so another workout stands in for it.
  await page.route("**/api/v1/home", (route) => route.fulfill({ json: { ...home, toConfirm: { id: home.next!.id, hasSets: false } } }));
  await page.route(`**/api/v1/workouts/${home.next!.id}`, (route) => route.abort());
  await page.goto("/app/talk?log=yesterday");
  await expect(page.getByText("Your workout of yesterday did not load.")).toBeVisible();
  await expect(page.getByText("saved already")).toHaveCount(0);
  await expect(mic(page)).toBeDisabled();
  await page.unroute(`**/api/v1/workouts/${home.next!.id}`);
  await button(page, "Try again").click();
  await expect(bubbles(page).first()).toContainText("Tell me what you did yesterday.");
  await expect(mic(page)).toBeEnabled();
});

test("pain leads to the fixed questions, and no is an answer", async ({ page }) => {
  const asked = await play(page, ["My knee hurts", "My knee hurts"], [
    { say: "Did something hurt?", askPain: "knee" }, { say: "Good that nothing hurts." }, { say: "Did something hurt?", askPain: "knee" },
  ]);
  await open(page);
  await say(page);
  const sheet = page.getByRole("dialog", { name: "Did something hurt?" });
  await expect(sheet.getByLabel("Knee")).toBeChecked();
  await shot(page, "pain");
  // Put away, the question stays.
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(button(page, "Answer the question")).toBeInViewport({ ratio: 1 });
  // Back closes only the sheet.
  await button(page, "Answer the question").click();
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/\/app\/talk$/);
  await button(page, "Answer the question").click();
  await sheet.getByRole("button", { name: "No, nothing hurts" }).click();
  await expect(bubbles(page).last()).toContainText("Good that nothing hurts.");
  expect(asked[1]).toMatchObject({ words: "My knee hurts", painAsked: true });

  await say(page);
  await sheet.getByRole("radio", { name: "Yes" }).check();
  await sheet.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Get help now" })).toBeVisible();
  await page.waitForTimeout(650);
  await button(page, "Close").click();
  await expect(bubbles(page).last()).toContainText("Rest now. Your health comes first.");
  await expect(bubbles(page).last()).toBeInViewport({ ratio: 1 });
  await expect(bubbles(page).last()).toBeFocused();
});

test("no and yes can also be said to the question about pain", async ({ page }) => {
  const hurt = { say: "Did something hurt?", askPain: "knee" } as const;
  const asked = await play(page, ["My knee hurts", "Yes", "No, nothing hurts"], [hurt, { say: "Good that nothing hurts." }]);
  await open(page);
  const sheet = page.getByRole("dialog", { name: "Did something hurt?" });
  await say(page);
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await say(page);
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await say(page);
  await expect(bubbles(page).last()).toContainText("Good that nothing hurts.");
  await expect(button(page, "Answer the question")).toHaveCount(0);
  expect(asked).toHaveLength(2);
  expect(asked[1]).toMatchObject({ words: "My knee hurts", painAsked: true });
});

test("a workout with sets that are not saved does not move, and is not skipped", async ({ page }) => {
  const { next } = await open(page);
  const [move] = next!.moves;
  const { items } = (await (await page.context().request.get(`/api/v1/workouts/${next!.id}`)).json()) as WorkoutView;
  const sets = [{ reps: 10, holdSeconds: null, weightKg: null, check: false }];
  await play(page, ["Ten", "Tomorrow at seven", "Skip it"], [
    { propose: { kind: "log", workoutId: next!.id, felt: null, entries: [{ exerciseId: items[0]!.exerciseId, said: move!.name, check: false, sets }] } },
    { propose: { kind: "move", workoutId: next!.id, to: { day: "tomorrow", time: "07:00" }, when: "tomorrow at 7:00 AM" } },
    { propose: { kind: "skip", workoutId: next!.id } },
  ]);
  await say(page);
  await expect(button(page, "Save my workout")).toBeVisible();
  await say(page);
  await expect(button(page, "Yes, move it")).toBeVisible();
  await page.waitForTimeout(650);
  await button(page, "Yes, move it").click();
  await expect(page.getByRole("log")).toContainText("Save your sets first, or they are lost.");
  await say(page);
  await expect(button(page, "Yes, skip it")).toBeVisible();
  await page.waitForTimeout(650);
  await button(page, "Yes, skip it").click();
  await expect(page.getByRole("log")).toContainText("Save your sets first, or they are lost.");
  await button(page, "Save my workout").click();
  await expect(page.getByText("Saved ✓")).toBeVisible();
});

test("the address says what the talk is about", async ({ page }) => {
  const home = await open(page, "/app/talk?log=today");
  await expect(bubbles(page).first()).toContainText(`Well done, ${home.displayName}. Tell me what you did.`);
  await expect(bubbles(page).first().getByRole("listitem")).toHaveCount(home.next!.moves.length);
  await shot(page, "today");
  await page.goto("/app/talk?log=yesterday");
  await expect(bubbles(page).first()).toContainText("This workout is saved already.");
});

test("fits small phones and large text", async ({ page }) => {
  await play(page, [], [{ say: "A long answer that needs more than one line on every phone, so that we see how it breaks." }]);
  await open(page);
  for (const size of [...SMALL, { width: 740, height: 360 }]) {
    for (const isLarge of [false, true]) {
      await page.setViewportSize(size);
      await page.goto("/app/talk?log=today");
      await expect(bubbles(page).first()).toBeVisible();
      if (isLarge) await largeText(page);
      await expectReachable(page, `${size.width} ${isLarge ? "large" : "normal"}`);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await shot(page, `fit-${isLarge ? "large" : "normal"}`);
      await expect(mic(page)).toBeInViewport({ ratio: 1 });
    }
  }
});

test("while resting, the chat says so and offers no training", async ({ page }) => {
  await open(page);
  await send(page, "/pain", { area: "other", urgent: true, source: "log" });
  const { restUntil } = (await (await page.context().request.get("/api/v1/home")).json()) as HomeView;
  const words = `You are resting until ${restUntil}, so there is no workout before that. Ask a doctor before you train again.`;
  await page.reload();
  await expect(bubbles(page).first()).toContainText(words);
  await expect(button(page, "Log my workout")).toHaveCount(0);
  await expect(button(page, "Change my time")).toHaveCount(0);
  await page.getByRole("textbox", { name: "Type to Maaya" }).fill("Can I train again today?");
  await button(page, "Send").click();
  await expect(bubbles(page)).toHaveCount(3);
  await expect(bubbles(page).last()).toContainText(words);
  await expect(button(page, "When can I train again?")).toBeVisible();
  await shot(page, "resting");
});

test("on a day without a workout only what is possible is offered", async ({ page }) => {
  const home = await open(page);
  await send(page, `/workouts/${home.next!.id}/decision`, { action: "skip" });
  await page.reload();
  await expect(button(page, "Change my time")).toBeVisible();
  await expect(button(page, "Log my workout")).toHaveCount(0);
  await button(page, "Change my time").click();
  await expect(bubbles(page).last()).toContainText("Your next workout is");
  await shot(page, "no-workout");
});

test("a pause sends the sentence, and after her answer it is the turn of the person again", async ({ page }) => {
  // A voice: a tone for a second and a half, and then a quiet room, again and again.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const [tone, gain, out] = [context.createOscillator(), context.createGain(), context.createMediaStreamDestination()];
      gain.gain.value = 0;
      for (let at = 0.5; at < 25; at += 6) {
        gain.gain.setValueAtTime(0.4, context.currentTime + at);
        gain.gain.setValueAtTime(0, context.currentTime + at + 1.5);
      }
      tone.connect(gain).connect(out);
      tone.start();
      return out.stream;
    };
  });
  await play(page, ["Hello", "What do I do today?"], [{ say: "Hi there." }, { say: "Squats today." }]);
  await open(page);
  await mic(page).click();
  await expect(line(page, "Talk now")).toBeVisible();
  await shot(page, "conversation");
  await expect(bubbles(page).filter({ hasText: "Hi there." })).toBeVisible({ timeout: 10_000 });
  await expect(line(page, "Talk now")).toBeVisible();
  await expect(bubbles(page).filter({ hasText: "Squats today." })).toBeVisible({ timeout: 10_000 });
});
