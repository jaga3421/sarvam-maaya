import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "./test";
import type { CallCard, CallTicket, HomeView } from "@/contracts/calls";
import { VOICE } from "../../playwright.config";
import { fakeSarvam, watchMicrophones } from "./sarvam";

// Live calls: the real voice package and our real routes. These tests play the voice service and call its tools.
test.use({ baseURL: VOICE.origin, launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });
test.describe.configure({ timeout: 90_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

async function send<T>(page: Page, path: string, data: unknown): Promise<T> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: { origin: VOICE.origin } });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return (await response.text().then((text) => (text ? JSON.parse(text) : null))) as T;
}
const read = async <T>(page: Page, path: string): Promise<T> => (await page.context().request.get(`/api/v1${path}`)).json() as Promise<T>;
const stateOf = async (page: Page, id: string) => (await read<{ call: CallCard }>(page, `/calls/${id}`)).call.state;

async function signIn(page: Page): Promise<void> {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona: "sample_beginner" });
  await send(page, "/consents", { kind: "calls", granted: true });
}
async function ring(page: Page): Promise<string> {
  const { call } = await send<{ call: CallCard }>(page, "/calls", { kind: "pre_workout", delaySeconds: 0 });
  await expect.poll(async () => (await read<HomeView>(page, "/home")).activeCall?.state).toBe("ringing");
  return call.id;
}
/** Late in the evening the next workout is already tomorrow's, and cannot be started or logged yet. */
async function todaysWorkout(page: Page) {
  const { next } = await read<HomeView>(page, "/home");
  if (next!.when.startsWith("today")) return next!;
  return (await send<{ home: HomeView }>(page, `/workouts/${next!.id}/decision`, { action: "move", to: { inMinutes: 5 } })).home.next!;
}
/** The sample person speaks Tamil. */
const DEAF = "Live coach இப்போ வர முடியல, அதனால இது short call: நீங்க பேசுறது இதுக்கு கேட்காது, பதிலை tap பண்ணுங்க.";
const AGAIN = "Live call மறுபடியும் try பண்ணுங்க";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.SHOTS}/voice-${name}-${page.viewportSize()!.width}.png` });
}

type Sarvam = Awaited<ReturnType<typeof fakeSarvam>>;
/** A tool of the agent, with the token it got at the start of the call. */
async function tool(page: Page, sarvam: Sarvam, name: string, body: object): Promise<{ ok: boolean; say: string; start: string }> {
  const { agent_variables: { call_token } } = sarvam.messages[0] as { agent_variables: { call_token: string } };
  const response = await page.request.post(`/api/hooks/voice/${name}`, {
    data: { call_token, ...body }, headers: { authorization: `Bearer ${VOICE.hookSecret}` },
  });
  expect(response.status()).toBe(200);
  return response.json();
}
async function talking(page: Page) {
  const sarvam = await fakeSarvam(page);
  const microphones = await watchMicrophones(page);
  await signIn(page);
  const id = await ring(page);
  await page.goto("/app/home");
  await page.getByRole("link", { name: "Answer" }).click();
  await expect(page.getByText("Uses your microphone.")).toBeVisible();
  await button(page, "Answer").click();
  await expect(page.getByText("Hi Asha, ready?")).toBeVisible();
  return { sarvam, microphones, id };
}

test("the coach talks, and a new time appears without a tap", async ({ page }) => {
  const { sarvam, microphones, id } = await talking(page);
  const address = page.url();
  expect(sarvam.headers[0]).not.toHaveProperty("x-lab");
  expect(sarvam.messages[0]).toMatchObject({ agent_variables: { user_name: "Asha", form_trend: expect.any(String) } });
  await expect(page.getByText("No microphone")).toBeHidden();
  sarvam.send({ type: "server.event.transcription", role: "user", content: "In an hour and a half please" });
  await expect(page.getByText("You: In an hour and a half please")).toBeVisible();

  // Not 60: in the evening the workout of the sample person already is in one hour, and nothing would move.
  const first = await tool(page, sarvam, "update-workout", { action: "move", in_minutes: "90" });
  await expect(page.getByText(`Moved to ${first.start}`)).toBeVisible({ timeout: 4_000 });
  const second = await tool(page, sarvam, "update-workout", { action: "move", in_minutes: "120" });
  await expect(page.getByText(`Moved to ${second.start}`)).toBeVisible({ timeout: 4_000 });
  await shot(page, "moved");

  await button(page, "Mute").click();
  await expect(button(page, "Mute")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Mute").click();
  await expect(button(page, "Mute")).toHaveAttribute("aria-pressed", "false");
  expect(await microphones.on()).toBe(1);

  sarvam.send({ type: "server.action.interaction_end" });
  await expect(heading(page, "Call ended")).toBeVisible();
  await expect(page.getByText(`Workout: ${second.start}`)).toBeVisible();
  await expect.poll(microphones.on).toBe(0);
  expect(await stateOf(page, id)).toBe("completed");
  expect(page.url()).toBe(address);
});

test("urgent pain told to the coach shows what to do, on the call, after it and after a reload", async ({ page }) => {
  const { sarvam, microphones, id } = await talking(page);
  await tool(page, sarvam, "report-pain", { area: "knee", urgent: "no" });
  await expect(page.getByText("Saved that your knee hurts")).toBeVisible({ timeout: 4_000 });
  await tool(page, sarvam, "report-pain", { area: "chest", urgent: "yes" });
  await expect(heading(page, "Get help now")).toBeVisible({ timeout: 4_000 });
  await expect(page.getByRole("link", { name: "Call 112" })).toHaveAttribute("href", "tel:112");
  // The coach may still be saying it.
  expect(await microphones.on()).toBe(1);
  expect(await stateOf(page, id)).toBe("in_call");
  await button(page, "Close").click();
  await expect(page.getByText("Your workout is stopped")).toBeVisible();
  await button(page, "End call").click();
  const stopped = async () => {
    await expect(page.getByText("Your workout is stopped. Rest now, and do not train today.")).toBeVisible();
    await expect(page.getByText("In India, dial 112.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Call 112" })).toBeVisible();
    await expect(button(page, "Start workout")).toBeHidden();
  };
  await expect(heading(page, "Call ended")).toBeVisible();
  await stopped();
  await shot(page, "urgent-ended");
  await page.goto(`/app/live?call=${id}`);
  await expect(heading(page, "Get help now")).toBeVisible();
  await button(page, "Close").click();
  await expect(heading(page, "This call has ended.")).toBeVisible();
  await stopped();
  await page.goto("/app/live");
  await expect(page.getByText(/^You are resting until tomorrow at /)).toBeVisible();
});

test("urgent pain that is saved just after hanging up still shows", async ({ page }) => {
  const { sarvam } = await talking(page);
  await button(page, "End call").click();
  await expect(heading(page, "Call ended")).toBeVisible();
  await tool(page, sarvam, "report-pain", { area: "chest", urgent: "yes" });
  await expect(heading(page, "Get help now")).toBeVisible({ timeout: 5_000 });
});

test("the live call after the workout: hanging up early sends the words once and keeps them nowhere", async ({ page }) => {
  const sarvam = await fakeSarvam(page);
  await signIn(page);
  const next = await todaysWorkout(page);
  await send(page, `/workouts/${next.id}/log`, { entries: [{ exerciseId: "push_up", variant: "knee", sets: [{ reps: 10 }, { reps: 10 }] }], source: "typed" });
  const { call: { id } } = await send<{ call: CallCard }>(page, "/calls", { kind: "post_workout", delaySeconds: 0 });
  await expect.poll(async () => (await read<HomeView>(page, "/home")).activeCall?.state).toBe("ringing");
  await page.goto(`/app/live?call=${id}`);
  await button(page, "Answer").click();
  await expect(page.getByText("Hi Asha, ready?")).toBeVisible();
  expect(sarvam.messages[0]).toMatchObject({ agent_variables: { workout_status: "done" } });
  sarvam.send({ type: "server.event.transcription", role: "user", content: "It was a blue elephant" });
  await expect(page.getByText("You: It was a blue elephant")).toBeVisible();

  const finish = page.waitForRequest(new RegExp(`/calls/${id}/finish$`));
  await button(page, "End call").click();
  expect((await finish).postDataJSON()).toMatchObject({ by: "user", transcript: expect.arrayContaining([{ who: "you", text: "It was a blue elephant" }]) });
  await expect(heading(page, "Call ended")).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain("elephant");
  await shot(page, "after-workout");
});

test("a dropped line keeps what was agreed", async ({ page }) => {
  const { sarvam, microphones, id } = await talking(page);
  const { start } = await tool(page, sarvam, "update-workout", { action: "move", in_minutes: "90" });
  sarvam.drop();
  await expect(heading(page, "The call dropped.")).toBeVisible();
  await expect(page.getByText("Anything you agreed is saved.")).toBeVisible();
  await expect(page.getByText(`Workout: ${start}`)).toBeVisible();
  await expect(button(page, "Call again")).toBeVisible();
  await expect.poll(microphones.on).toBe(0);
  await expect.poll(() => stateOf(page, id)).toBe("failed");
});

test("the questions about pain stay when the coach hangs up", async ({ page }) => {
  const { sarvam, microphones } = await talking(page);
  await button(page, "Something hurts").click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("Where does it hurt?")).toBeVisible();
  sarvam.send({ type: "server.action.interaction_end" });
  await expect.poll(microphones.on).toBe(0);
  await page.waitForTimeout(1_000);
  await sheet.getByRole("radio", { name: "Yes" }).check();
  await sheet.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("link", { name: "Call 112" })).toBeVisible();
  await button(page, "Close").click();
  await expect(heading(page, "Call ended")).toBeVisible();
});

test("telling what hurts ends the live call", async ({ page }) => {
  const { microphones, id } = await talking(page);
  await button(page, "Something hurts").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
  expect(await microphones.on()).toBe(1);
  await button(page, "Something hurts").click();
  await sheet.getByRole("radio", { name: "Knee" }).check();
  await sheet.getByRole("radio", { name: "No", exact: true }).check();
  await sheet.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("I have taken out the moves that load your knee.")).toBeVisible();
  await expect.poll(microphones.on).toBe(0);
  await expect.poll(() => stateOf(page, id)).toBe("completed");
});

test("a call ended from another window stops listening here", async ({ page }) => {
  const { microphones, id } = await talking(page);
  await send(page, `/calls/${id}/finish`, { by: "user", seconds: 1 });
  await expect(heading(page, "Call ended")).toBeVisible({ timeout: 6_000 });
  await expect.poll(microphones.on).toBe(0);
});

test("when the voice service does not answer, the short version takes over", async ({ page }) => {
  // Our server has only the fake here, which gives no link.
  const microphones = await watchMicrophones(page);
  await signIn(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Answer").click();
  await expect(page.getByText("Hi Asha, this is Maaya, your AI coach.")).toBeVisible();
  await expect(page.getByText(DEAF)).toBeVisible();
  await expect(button(page, "Mute")).toBeHidden();
  await expect.poll(microphones.on).toBe(0);
  await shot(page, "short");
});

test("a refused microphone gives the call by taps", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });
  await signIn(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Answer").click();
  await page.getByText("Microphone இல்ல, அதனால பதிலை tap பண்ணுங்க.").click();
  await expect(page.getByText(/^On iPhone: Settings/)).toBeVisible();
  await expect(button(page, "Yes, that works")).toBeVisible({ timeout: 30_000 });
});

test("after the minutes of the day nobody is asked for the microphone", async ({ page }) => {
  const microphones = await watchMicrophones(page);
  await signIn(page);
  // 13 calls of 3 minutes, and one minute is left of the 40.
  for (let i = 0; i < 13; i++) {
    const id = await ring(page);
    const ticket = await send<CallTicket>(page, `/calls/${id}/answer`, { mic: "granted" });
    expect(ticket.engine).toBe("voice_agent");
    await send(page, `/calls/${id}/connected`, {});
    await send(page, `/calls/${id}/finish`, { by: "coach", seconds: 170 });
  }
  await page.goto(`/app/live?call=${await ring(page)}`);
  await expect(button(page, "Answer")).toBeVisible();
  await expect(page.getByText("Uses your microphone.")).toBeHidden();
  await button(page, "Answer").click();
  await expect(page.getByText("இன்னைக்கு உங்க live நிமிஷங்கள் முடிஞ்சிருச்சு, அதனால இது short call")).toBeVisible();
  await expect(button(page, AGAIN)).toBeHidden();
  await shot(page, "no-minutes");
  expect(await microphones.opened()).toBe(0);
});

/** Holds back the voice package, and nothing else, from the first moment on. */
async function holdVoicePackage(page: Page) {
  let held = 0;
  let open = (_how: "continue" | "abort") => {};
  const gate = new Promise<"continue" | "abort">((resolve) => (open = resolve));
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    const response = await route.fetch();
    if (!(await response.text()).includes("client.action.interaction_start")) return route.fulfill({ response });
    held++;
    await ((await gate) === "abort" ? route.abort("internetdisconnected") : route.fulfill({ response }));
  });
  return { held: () => held, open: (how: "continue" | "abort") => open(how) };
}

test("the voice package loads while it rings, and a slow line still becomes a live call", async ({ page }) => {
  const scripts = await holdVoicePackage(page);
  scripts.open("continue");
  await fakeSarvam(page);
  // Longer than the 10 seconds that a call once had to connect.
  await page.route("**/api/voice-link/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 12_000));
    await route.fallback();
  });
  await signIn(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await expect(button(page, "Answer")).toBeVisible();
  await expect.poll(scripts.held).toBe(1);
  await button(page, "Answer").click();
  await expect(heading(page, "Connecting to your coach…")).toBeVisible();
  await expect(page.getByText("This can take up to half a minute. Speak when you hear the coach.")).toBeVisible();
  await shot(page, "connecting");
  await page.waitForTimeout(10_500);
  await expect(heading(page, "Connecting to your coach…")).toBeVisible();
  await expect(page.getByText("Hi Asha, ready?")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(DEAF)).toBeHidden();
  expect(scripts.held()).toBe(1);
});

test("from the short call one tap leads to another try at the live one", async ({ page }) => {
  await signIn(page);
  const first = await ring(page);
  await page.goto(`/app/live?call=${first}`);
  await button(page, "Answer").click();
  await expect(page.getByText(DEAF)).toBeVisible();
  await expect(button(page, "Mute")).toBeHidden();
  await page.addStyleTag({ content: "html { font-size: 200% !important }" });
  expect(await page.locator("main").evaluate((main) => main.scrollWidth <= main.clientWidth)).toBe(true);
  await shot(page, "short-200");
  await fakeSarvam(page);
  await button(page, AGAIN).click();
  await expect(heading(page, "Trying the live call again")).toBeVisible();
  await expect(heading(page, "Coach is calling")).toBeVisible({ timeout: 20_000 });
  expect(await stateOf(page, first)).toBe("completed");
  await button(page, "Answer").click();
  await expect(page.getByText("Hi Asha, ready?")).toBeVisible();
  await expect(button(page, "Mute")).toBeVisible();
  await button(page, "End call").click();
  await expect(heading(page, "Call ended")).toBeVisible();
});

test("leaving while the voice file loads starts no call and leaves nothing on", async ({ page }) => {
  const sarvam = await fakeSarvam(page);
  const microphones = await watchMicrophones(page);
  await signIn(page);
  const id = await ring(page);
  const scripts = await holdVoicePackage(page);
  await page.goto("/app/home");
  await page.getByRole("link", { name: "Answer" }).click();
  await expect(button(page, "Answer")).toBeVisible();
  await button(page, "Answer").click();
  await expect.poll(scripts.held).toBeGreaterThan(0);
  await expect.poll(microphones.on).toBe(1);
  await page.goBack();
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await expect.poll(microphones.on).toBe(0);
  scripts.open("continue");
  await page.waitForTimeout(1_500);
  expect([await microphones.on(), await microphones.opened(), sarvam.headers.length, sarvam.messages.length]).toEqual([0, 1, 0, 0]);
  expect(await stateOf(page, id)).toBe("completed");
});

test("going offline while the voice file loads ends the call and turns the microphone off", async ({ page, context }) => {
  const sarvam = await fakeSarvam(page);
  const microphones = await watchMicrophones(page);
  await signIn(page);
  const id = await ring(page);
  const scripts = await holdVoicePackage(page);
  await page.goto(`/app/live?call=${id}`);
  await expect(button(page, "Answer")).toBeVisible();
  await button(page, "Answer").click();
  await expect.poll(scripts.held).toBeGreaterThan(0);
  // The server has the answer, and only the file is missing.
  await expect.poll(() => stateOf(page, id)).toBe("in_call");
  await context.setOffline(true);
  scripts.open("abort");
  await expect(heading(page, "We could not load this page.")).toBeVisible({ timeout: 15_000 });
  await expect.poll(microphones.on).toBe(0);
  await context.setOffline(false);
  // The end of the call is sent again by itself.
  await expect.poll(() => stateOf(page, id), { timeout: 12_000 }).toBe("failed");
  await button(page, "Try again").click();
  await expect(heading(page, "This call has ended.")).toBeVisible();
  expect(sarvam.messages).toHaveLength(0);
});

test("only a voice file that fails: the short version takes over", async ({ page }) => {
  const microphones = await watchMicrophones(page);
  await signIn(page);
  const scripts = await holdVoicePackage(page);
  scripts.open("abort");
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Answer").click();
  await expect(page.getByText(DEAF)).toBeVisible();
  await expect.poll(microphones.on).toBe(0);
});

test("a live call fits the screen at twice the text size", async ({ page }) => {
  await talking(page);
  await page.addStyleTag({ content: "html { font-size: 200% !important }" });
  expect(await page.locator("main").evaluate((main) => main.scrollWidth <= main.clientWidth)).toBe(true);
  await button(page, "End call").scrollIntoViewIfNeeded();
  await shot(page, "200");
});

test("the move test shows each saved change once", async ({ page }) => {
  await page.context().request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: { origin: VOICE.origin } });
  await page.goto("/app/lab/voice");
  await expect(page.getByText("Sign in as a sample person first.")).toBeVisible();
  await expect(button(page, "Start the move test")).toBeDisabled();
  const sarvam = await fakeSarvam(page);
  await signIn(page);
  await page.reload();
  await button(page, "Start the move test").click();
  await expect(page.getByText("Talk to the coach")).toBeVisible({ timeout: 15_000 });
  const { start } = await tool(page, sarvam, "update-workout", { action: "move", in_minutes: "60" });
  await tool(page, sarvam, "update-workout", { action: "move", in_minutes: "60" });
  await expect(page.getByRole("listitem").filter({ hasText: start })).toBeVisible({ timeout: 4_000 });
  await page.waitForTimeout(1_500);
  await shot(page, "lab");
  sarvam.send({ type: "server.action.interaction_end" });
  const text = await page.locator("pre").innerText();
  expect(text.match(/Change after/g)).toHaveLength(1);
  expect(text).toContain("Ended by: coach");
  expect(text).not.toMatch(/Asha|ticket/);
});

/** A microphone that opens only when the test says so, and counts how many are open. */
const slowMicrophone = (page: Page) => page.addInitScript(() => {
  const state = { asked: 0, open: 0, allow: () => {} };
  Object.assign(window, { testMic: state });
  navigator.mediaDevices.getUserMedia = () => {
    state.asked++;
    return new Promise((resolve) => (state.allow = () => {
      state.open++;
      resolve({ getTracks: () => [{ stop: () => state.open-- }] } as unknown as MediaStream);
    }));
  };
});
type TestMic = { testMic: { asked: number; open: number; allow: () => void } };
const openMicrophones = (page: Page) => page.evaluate(() => (window as unknown as TestMic).testMic.open);
const allow = (page: Page) => page.evaluate(() => (window as unknown as TestMic).testMic.allow());

test("going back while the microphone question is open leaves nothing on", async ({ page }) => {
  await slowMicrophone(page);
  await signIn(page);
  const id = await ring(page);
  const answers: string[] = [];
  page.on("request", (request) => void (request.url().endsWith("/answer") && answers.push(request.url())));
  await page.goto("/app/home");
  await page.getByRole("link", { name: "Answer" }).click();
  await button(page, "Answer").dblclick();
  await expect(heading(page, "Connecting to your coach…")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as TestMic).testMic.asked)).toBe(1);
  // The router keeps the same page alive here, so nothing but our own clean-up can help.
  await page.goBack();
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await allow(page);
  await expect.poll(() => openMicrophones(page)).toBe(0);
  await page.waitForTimeout(500);
  expect(answers).toEqual([]);
  expect((await read<{ call: CallCard }>(page, `/calls/${id}`)).call.state).toBe("ringing");
});

test("losing the connection while answering says so, lets the microphone go, and can be tried again", async ({ page, context }) => {
  await slowMicrophone(page);
  await signIn(page);
  await page.goto(`/app/live?call=${await ring(page)}`);
  await button(page, "Answer").click();
  await context.setOffline(true);
  await allow(page);
  await expect(heading(page, "We could not load this page.")).toBeVisible({ timeout: 15_000 });
  expect(await openMicrophones(page)).toBe(0);
  await context.setOffline(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await button(page, "Answer").click();
  await allow(page);
  // The voice service is not there, so it is the script, which does not listen.
  await expect(page.getByText("Hi Asha, this is Maaya, your AI coach.")).toBeVisible();
  expect(await openMicrophones(page)).toBe(0);
});

test("in the Android app the microphone ends with the call, and advice that comes just after it is told to the phone", async ({ page }) => {
  await page.addInitScript(() => {
    const asked: [string, object][] = [];
    Object.assign(window, { asked, Capacitor: { getPlatform: () => "android", nativePromise: async (_: string, method: string, options: object) => {
      asked.push([method, options]);
      return method === "showsCall" ? { isAnswered: false } : { canRing: false, notifications: "denied", microphone: "granted", fullScreen: true };
    } } });
  });
  const { sarvam, microphones } = await talking(page);
  const end = () => page.evaluate(() =>
    (window as unknown as { asked: [string, object][] }).asked.filter(([method]) => ["callOn", "callOff", "showsAdvice"].includes(method)));
  // The coach hangs up, and only then its report is saved.
  sarvam.send({ type: "server.action.interaction_end" });
  await expect(heading(page, "Call ended")).toBeVisible();
  await tool(page, sarvam, "report-pain", { area: "chest", urgent: "yes" });
  await expect(heading(page, "Get help now")).toBeVisible({ timeout: 5_000 });
  expect(await microphones.on()).toBe(0);
  expect(await end()).toEqual([["callOn", { usesMic: false }], ["callOn", { usesMic: true }], ["callOff", {}], ["showsAdvice", { isOn: true }]]);
  await button(page, "Close").click();
  await expect.poll(async () => (await end())[4]).toEqual(["showsAdvice", { isOn: false }]);
});
for (const place of ["home", "a started workout"]) test(`an urgent report that comes after the call shows the advice once on ${place}`, async ({ page }) => {
  const { sarvam } = await talking(page);
  await todaysWorkout(page);
  await button(page, "End call").click();
  await expect(heading(page, "Call ended")).toBeVisible();
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  if (place !== "home") {
    await page.getByRole("link", { name: "Start workout", exact: true }).click();
    await expect(page.getByLabel("Reps done", { exact: true })).toBeVisible();
  }
  await tool(page, sarvam, "report-pain", { area: "chest" });
  await expect(heading(page, "Get help now")).toBeVisible({ timeout: 6_000 });
  await expect(page.getByRole("link", { name: "Call 112" })).toBeVisible();
  await shot(page, `late-${place === "home" ? "home" : "workout"}`);
  await button(page, "Close").click();
  if (place === "home") await expect(page.getByText("Welcome Asha")).toBeVisible();
  else await expect(heading(page, "Your workout is stopped.")).toBeVisible();
  await page.goto("/app/home");
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await expect(page.getByRole("link", { name: "Start workout", exact: true })).toHaveCount(0);
  // Long enough for another look.
  await page.waitForTimeout(6_000);
  await expect(heading(page, "Get help now")).toHaveCount(0);
});
