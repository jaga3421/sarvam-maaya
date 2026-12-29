import { randomUUID } from "node:crypto";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { Command } from "@/contracts/commands";
import { expectReachable, largeText, SMALL } from "./layout";
import { expect, type Page, test } from "./test";

test.describe.configure({ timeout: 60_000 });

/** A microphone that is silent until the test speaks, so nobody is recorded. */
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  await context.addInitScript(() => {
    const tracks: MediaStreamTrack[] = [];
    let speak = () => {};
    navigator.mediaDevices.getUserMedia = async () => {
      const sound = new AudioContext();
      const out = sound.createMediaStreamDestination();
      speak = () => {
        const tone = sound.createOscillator();
        tone.connect(out);
        tone.start();
        tone.stop(sound.currentTime + 0.4);
      };
      tracks.push(...out.stream.getTracks());
      return out.stream;
    };
    const said: string[] = [];
    let endSpeech = () => {};
    Object.defineProperty(window, "speechSynthesis", { value: {
      speak: (words: SpeechSynthesisUtterance) => {
        said.push(words.text);
        endSpeech = () => words.onend?.(new Event("end") as SpeechSynthesisEvent);
      },
      cancel: () => {},
    } });
    Object.assign(window, { hands: { speak: () => speak(), on: () => tracks.filter(({ readyState }) => readyState === "live").length, opened: () => tracks.length, said, endSpeech: () => endSpeech() } });
  });
});
interface Hands { speak: () => void; on: () => number; opened: () => number; said: string[]; endSpeech: () => void }
const hands = <T>(page: Page, use: (hands: Hands) => T) =>
  page.evaluate(`(${String(use)})(window.hands)`) as Promise<T>;
const isOn = (page: Page) => hands(page, (it) => it.on());

async function send<T>(page: Page, path: string, data: unknown): Promise<T> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: { origin: test.info().project.use.baseURL! } });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return (await response.text().then((text) => (text ? JSON.parse(text) : null))) as T;
}
const read = async <T>(page: Page, path: string): Promise<T> => (await page.context().request.get(`/api/v1${path}`)).json() as Promise<T>;
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });
const toggle = (page: Page) => page.getByRole("switch", { name: "Hands-free" });
const status = (page: Page) => page.getByRole("region", { name: "Hands-free" }).getByRole("status");
/** The short sign in the top line, for a phone on its side. */
const sign = (page: Page) => page.getByText("Listening", { exact: true });
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/hands-${name}-${page.viewportSize()!.width}.png` });
};

/** Opens the workout of today with moves of this type. */
async function open(page: Page, type: "calisthenics" | "yoga" = "calisthenics"): Promise<WorkoutView> {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona: "sample_beginner" });
  let { next } = await read<HomeView>(page, "/home");
  if (!next!.when.startsWith("today")) {
    ({ home: { next } } = await send<{ home: HomeView }>(page, `/workouts/${next!.id}/decision`, { action: "move", to: { inMinutes: 5 } }));
  }
  let workout = await read<WorkoutView>(page, `/workouts/${next!.id}`);
  if (workout.type !== type) workout = await send<WorkoutView>(page, `/workouts/${workout.id}/type`, { type });
  await page.goto("/app/live?start=1");
  await expect(heading(page, workout.items[0].name)).toBeVisible();
  return workout;
}
/** Says something, which the service hears as this command. */
async function say(page: Page, command: Command | null) {
  await expect(status(page)).not.toHaveText("Starting the microphone…");
  await expect.poll(() => isOn(page)).toBe(1);
  await page.route("**/command", (route) => route.fulfill({ json: { command } }), { times: 1 });
  const heard = page.waitForResponse("**/command");
  // The room has to be known before a word can stand out.
  await page.waitForTimeout(700);
  await hands(page, (it) => it.speak());
  const request = (await heard).request();
  expect(request.headers()["content-type"]).toBe("audio/wav");
  expect(request.postDataBuffer()!.length).toBeLessThan(2 * 32_000);
}

test("goes through sets with a few words, and takes a done back", async ({ page }) => {
  const { items: [first] } = await open(page);
  await expect(toggle(page)).not.toBeChecked();
  expect(await hands(page, (it) => it.opened())).toBe(0);
  await toggle(page).check();
  await expect(status(page)).toHaveText("Listening.");
  await shot(page, "on");

  await say(page, "done");
  await expect(heading(page, "Rest")).toBeVisible();
  await expect(status(page)).toHaveText("Heard “done”. You can take it back.");
  await shot(page, "rest");
  await button(page, "Take back set 1").click();
  await expect(heading(page, first.name)).toBeVisible();
  await expect(button(page, "Set 1 done")).toBeVisible();

  await say(page, "done");
  await expect(heading(page, "Rest")).toBeVisible();
  const left = async () => Number(await page.getByRole("timer").textContent());
  const before = await left();
  await say(page, "rest_more");
  await expect(status(page)).toHaveText("30 seconds more.");
  expect(await left()).toBeGreaterThan(before + 15);
  await say(page, "next");
  await expect(button(page, "Set 2 done")).toBeVisible();
  // Buttons work as before.
  await button(page, "Set 2 done").click();
  await expect(button(page, `Take back set 2 of ${first.name}`)).toBeVisible();
});

test("somebody who asked for voice help finds the switch first, and still has to tap it", async ({ page }) => {
  const { items: [first] } = await open(page);
  const { profile } = await read<{ profile: Record<string, unknown> & { injuries: { id: string }[] } }>(page, "/profile");
  const saved = await page.context().request.put("/api/v1/profile", {
    data: { ...profile, handsFree: true, injuries: profile.injuries.map((injury) => ({ ...injury, id: undefined })) }, headers: { origin: test.info().project.use.baseURL! },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  for (const size of SMALL) {
    await page.setViewportSize(size);
    await page.goto("/app/live?start=1");
    await expect(page.getByText("You wanted voice help. Turn it on.")).toBeVisible();
    await expect(toggle(page)).toHaveCount(1);
    await expect(toggle(page)).not.toBeChecked();
    expect((await toggle(page).boundingBox())!.y).toBeLessThan((await heading(page, first.name).boundingBox())!.y);
    await shot(page, "wanted");
  }
  expect(await hands(page, (it) => it.opened())).toBe(0);
  await toggle(page).check();
  await expect(status(page)).toHaveText("Listening.");
  await expect(page.getByText("You wanted voice help. Turn it on.")).toHaveCount(0);
  await shot(page, "wanted-on");
  await say(page, "done");
  await expect(heading(page, "Rest")).toBeVisible();
  await expect(toggle(page)).toHaveCount(1);
});

test("a hold starts with next, and stop ends it at once and not the workout", async ({ page }) => {
  await open(page, "yoga");
  while (!(await button(page, "Start hold").isVisible())) await button(page, "Skip this move").click();
  await toggle(page).check();
  await say(page, "done");
  await expect(status(page)).toHaveText("Say “next” to start the hold.");
  await say(page, "next");
  await expect(heading(page, /^(Get ready|Hold )/)).toBeVisible();
  await expect(heading(page, /^Hold /)).toBeVisible({ timeout: 6_000 });
  await shot(page, "hold");
  await page.waitForTimeout(1_200);
  await say(page, "stop");
  await expect(heading(page, /^Hold /)).toBeHidden();
  await expect(status(page)).toHaveText("Hold stopped.");
  await expect(button(page, /^Take back (set 1|the first side)/)).toBeVisible();
  await say(page, "stop");
  await expect(status(page)).toHaveText(/^To end the workout, say “stop” again\./);
  await hands(page, (it) => it.endSpeech());
  await say(page, "stop");
  // The sets are checked in the chat, and leaving the page turns the microphone off.
  await expect(page).toHaveURL(/\/app\/talk\?log=today$/);
  await expect(page.getByRole("region", { name: "Your sets" })).toBeVisible();
});

test("it hurts opens the questions at once, and the microphone is off behind them", async ({ page }) => {
  await open(page);
  await toggle(page).check();
  await say(page, "hurts");
  await expect(page.getByRole("dialog", { name: "Something hurts" })).toBeVisible();
  await expect.poll(() => isOn(page)).toBe(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect.poll(() => isOn(page)).toBe(1);
});

test("the microphone is off with the switch, on a hidden page, and while the phone speaks", async ({ page }) => {
  await open(page);
  await toggle(page).check();
  await say(page, "left");
  await expect.poll(() => hands(page, (it) => it.said.join())).toMatch(/^This is set 1 of \d\. Then \d more moves?\.$/);
  await expect.poll(() => isOn(page)).toBe(0);
  await hands(page, (it) => it.endSpeech());
  await expect.poll(() => isOn(page)).toBe(1);

  const look = (state: string) => page.evaluate((to) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => to });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
  await look("hidden");
  await expect.poll(() => isOn(page)).toBe(0);
  await look("visible");
  await expect.poll(() => isOn(page)).toBe(1);
  await toggle(page).uncheck();
  await expect.poll(() => isOn(page)).toBe(0);
  await expect(status(page)).toHaveText("");
});

test("a late done does nothing to the next view, and other words do nothing", async ({ page }) => {
  await open(page);
  await toggle(page).check();
  await say(page, null);
  await expect(button(page, "Set 1 done")).toBeVisible();

  let answer = () => {};
  const gate = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/command", async (route) => {
    await gate;
    await route.fulfill({ json: { command: "done" } });
  }, { times: 1 });
  const asked = page.waitForRequest("**/command");
  await page.waitForTimeout(700);
  await hands(page, (it) => it.speak());
  await asked;
  await button(page, "Set 1 done").click();
  await button(page, "Skip rest").click();
  await expect(button(page, "Set 2 done")).toBeVisible();
  const answered = page.waitForResponse("**/command");
  answer();
  await answered;
  await page.waitForTimeout(500);
  await expect(button(page, "Set 2 done")).toBeVisible();
});

test("a third piece waits for its turn, and stop in it still acts", async ({ page }) => {
  await open(page);
  await toggle(page).check();
  await expect.poll(() => isOn(page)).toBe(1);
  let [answer, asked] = [() => {}, 0];
  const gate = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/command", async (route) => {
    const mine = ++asked;
    if (mine <= 2) await gate;
    await route.fulfill({ json: { command: mine === 3 ? "stop" : null } });
  });
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(1_300);
    await hands(page, (it) => it.speak());
  }
  await page.waitForTimeout(1_300);
  expect(asked).toBe(2);
  answer();
  await expect(status(page)).toHaveText(/^To end the workout, say “stop” again\./);
  expect(asked).toBe(3);
});

test("one stop alone asks and changes nothing, and a second one ends the workout", async ({ page }) => {
  await open(page);
  await toggle(page).check();
  const question = "To end the workout, say “stop” again. If your set is done, say “done”.";
  // It can be a "done" that was heard wrong, so the set can still be counted.
  await say(page, "stop");
  await expect(status(page)).toHaveText(question);
  await expect.poll(() => hands(page, (it) => it.said)).toEqual([question]);
  await expect(button(page, "Set 1 done")).toBeVisible();
  await hands(page, (it) => it.endSpeech());
  await say(page, "done");
  await expect(heading(page, "Rest")).toBeVisible();
  await button(page, "Take back set 1").click();
  await expect(button(page, "Set 1 done")).toBeVisible();

  await say(page, "stop");
  await expect.poll(() => hands(page, (it) => it.said.length)).toBe(2);
  await hands(page, (it) => it.endSpeech());
  await say(page, "stop");
  // No set was counted, so the log begins with that.
  await expect(heading(page, "No sets yet")).toBeVisible();
});

test("over the limit of the day it turns itself off and says so", async ({ page }) => {
  await open(page);
  await toggle(page).check();
  await expect.poll(() => isOn(page)).toBe(1);
  await page.route("**/command", (route) => route.fulfill({ status: 429, json: { error: { code: "RATE_LIMITED", message: "x", retryable: false } } }));
  await page.waitForTimeout(700);
  await hands(page, (it) => it.speak());
  await expect(status(page)).toHaveText("That was all for hands-free today. Use the buttons.");
  await expect(toggle(page)).toHaveCount(0);
  await expect(button(page, "Try again")).toHaveCount(0);
  expect(await isOn(page)).toBe(0);
});

test("without a microphone it says so", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });
  await toggle(page).click();
  await expect(status(page)).toHaveText("Microphone is off. Use the buttons.");
  await expect(toggle(page)).toHaveCount(0);
  await expect(page.getByText("You can say in English")).toHaveCount(0);
  await shot(page, "refused");
  // The same small line on the next move, and one more tap when the microphone is there again.
  await button(page, "Skip this move").click();
  await expect(status(page)).toHaveText("Microphone is off. Use the buttons.");
  await page.evaluate(() => {
    delete (navigator.mediaDevices as Partial<MediaDevices>).getUserMedia;
    navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream;
  });
  await button(page, "Try again").click();
  await expect(status(page)).toHaveText("Listening.");
  await expect(toggle(page)).toBeChecked();
  await expect(page.getByText("You can say in English")).toBeVisible();
});

test("fits small phones and large text, with the main button in view on its side", async ({ page }) => {
  await open(page);
  await toggle(page).check();
  await expect(status(page)).toHaveText("Listening.");
  for (const [where, main] of [["move", "Set 1 done"], ["rest", "Skip rest"]] as const) {
    if (where === "rest") await button(page, "Set 1 done").click();
    await expect(button(page, main)).toBeVisible();
    for (const size of SMALL) {
      await page.setViewportSize(size);
      await expectReachable(page, `${where} ${size.width}`);
    }
    const large = await largeText(page);
    await expectReachable(page, `${where}, 200% text`);
    await toggle(page).scrollIntoViewIfNeeded();
    await shot(page, `${where}-large`);
    await large.evaluate((style) => (style as unknown as { remove(): void }).remove());
    await page.setViewportSize({ width: 740, height: 360 });
    await expect(button(page, main)).toBeInViewport({ ratio: 1 });
    await expect(button(page, "Something hurts")).toBeInViewport({ ratio: 1 });
    await expect(sign(page)).toBeInViewport({ ratio: 1 });
    await expectReachable(page, `${where} 740 x 360`);
    await shot(page, `${where}-wide`);
    const largeWide = await largeText(page);
    await expect(sign(page)).toBeInViewport({ ratio: 1 });
    await expectReachable(page, `${where} 740 x 360, 200% text`);
    await shot(page, `${where}-wide-large`);
    await largeWide.evaluate((style) => (style as unknown as { remove(): void }).remove());
    await page.setViewportSize(SMALL[0]!);
    await expect(sign(page)).toBeHidden();
    await shot(page, `${where}-small`);
  }
  await page.setViewportSize({ width: 740, height: 360 });
  await expect(sign(page)).toBeInViewport({ ratio: 1 });
  await toggle(page).click();
  await expect(sign(page)).toHaveCount(0);
  expect(await isOn(page)).toBe(0);
});

test("on its side, the top line says Listening only while the microphone is on", async ({ page }) => {
  await open(page);
  await page.setViewportSize({ width: 740, height: 360 });
  await page.evaluate(() => {
    const real = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = async (wish) => {
      await new Promise<void>((resolve) => Object.assign(window, { allow: resolve }));
      navigator.mediaDevices.getUserMedia = real;
      return real(wish);
    };
  });
  await toggle(page).click();
  await expect(status(page)).toHaveText("Starting the microphone…");
  // A function, because the page forbids running text as a script.
  await page.waitForFunction(() => "allow" in window);
  await expect(sign(page)).toHaveCount(0);
  await page.evaluate("window.allow()");
  await expect(status(page)).toHaveText("Listening.");
  await page.locator("main").evaluate((main) => main.scrollTo(0, 0));
  await expect(sign(page)).toBeInViewport({ ratio: 1 });
  // Paused, because the phone speaks.
  await say(page, "left");
  await expect.poll(() => isOn(page)).toBe(0);
  await expect(sign(page)).toHaveCount(0);
  await hands(page, (it) => it.endSpeech());
  await expect(sign(page)).toBeInViewport({ ratio: 1 });
  await toggle(page).click();
  await expect(sign(page)).toHaveCount(0);
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });
  await toggle(page).click();
  await expect(status(page)).toHaveText("Microphone is off. Use the buttons.");
  await expect(sign(page)).toHaveCount(0);
});
