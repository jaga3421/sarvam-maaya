import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallTicket, HomeView } from "@/contracts/calls";
import type { UserDoc } from "@/domain/types";
import type { LanguageModel } from "@/ports/language-model";
import { lines, ORIGIN, post, setUpServer } from "./setup";

vi.mock("next/server", () => ({ after: () => {} }));
/** What the language model answers in this test. */
const model = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock("@/server/language", () => ({ getLanguageModel: () => model as unknown as LanguageModel, getLanguageDeps: () => ({}) }));

const SECRET = "test-only-hook-secret-that-is-long-enough-00000";
const VOICE = {
  ENGINE_PRE: "scripted", ENGINE_POST: "voice_agent", VOICE_ENABLED: "1", SARVAM_ORG_ID: "org", SARVAM_WORKSPACE_ID: "space",
  SARVAM_POST_AGENT_ID: "agent", SARVAM_POST_AGENT_VERSION: "9", VOICE_HOOK_SECRET: SECRET, SARVAM_FAKE: "1",
};
const FIXED = "Take it easy tonight, and sleep at your usual time. Tomorrow is push day, starting with push-ups at 7:00 PM.";
const TOLD = { sets_and_reps: "Three sets of 15 crunches and three planks of 30 seconds", feeling: "Tired, that was hard" };
const HEARD = {
  felt: "hard", pain_area: null, advice: "That was tough, so keep the evening slow and sleep well.",
  entries: [{ move: "crunch", said: "crunches", amounts: [15, 15, 15] }, { move: "plank", said: "planks", amounts: [30, 30, 30] }],
};

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
let app: Awaited<ReturnType<typeof load>>;
async function load() {
  setUpServer();
  for (const [name, value] of Object.entries(VOICE)) vi.stubEnv(name, value);
  vi.resetModules();
  delete (globalThis as { maayaStores?: unknown }).maayaStores;
  const [enter, consents, calls, answer, connected, finish, save, home, container, cookies, session, ring, invite, link] = await Promise.all([
    import("@/app/api/v1/session/route"), import("@/app/api/v1/consents/route"), import("@/app/api/v1/calls/route"), import("@/app/api/v1/calls/[id]/answer/route"),
    import("@/app/api/v1/calls/[id]/connected/route"), import("@/app/api/v1/calls/[id]/finish/route"), import("@/app/api/hooks/voice/save-and-advise/route"),
    import("@/app/api/v1/home/route"), import("@/server/container"), import("@/server/cookies"), import("@/server/session"), import("@/services/ring"),
    import("@/server/invite"), import("@/services/voice-link"),
  ]);
  return {
    enter: enter.POST, consents: consents.POST, calls: calls.POST, answer: answer.POST, connected: connected.POST, finish: finish.POST, save: save.POST,
    home: home.GET, ...container, ...cookies, ...session, ...ring, ...invite, ...link,
  };
}
beforeEach(async () => {
  vi.useFakeTimers({ now: new Date("2026-12-26T17:10:00.000Z"), toFake: ["Date"] }); // 10:40 PM, when other samples already show tomorrow
  model.ask.mockReset().mockResolvedValue(HEARD);
  app = await load();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function person(persona = "after_abs_day") {
  const entered = await app.enter(post("/api/v1/session", { persona }, { cookie: `maaya_invite=${app.seal({ inv: app.inviteMark() })}` }), { params: Promise.resolve({}) });
  const cookie = entered.headers.get("set-cookie")!.split(";")[0]!;
  const actor = await app.getActor(new Request(ORIGIN, { headers: { cookie } }));
  const call = async (handler: Handler, id = "", body?: unknown) => {
    const request = body === undefined ? new Request(`${ORIGIN}/api/v1/x`, { headers: { cookie } }) : post("/api/v1/x", body, { cookie });
    const response = await handler(request, { params: Promise.resolve({ id }) });
    const text = await response.text();
    expect(response.ok, text).toBe(true);
    return text ? JSON.parse(text) : null;
  };
  await call(app.consents, "", { kind: "calls", granted: true });
  /** One take, up to the point where both talk. */
  const take = async () => {
    const id = (await call(app.calls, "", { kind: "post_workout", delaySeconds: 5 })).call.id as string;
    vi.setSystemTime(Date.now() + 5_000);
    expect((await app.ringNow(app.getDeps(), actor, id)).rang).toBe(true);
    const ticket = (await call(app.answer, id, { mic: "granted" })) as CallTicket;
    if (ticket.engine !== "voice_agent") throw new Error(`not live: ${ticket.fallbackReason}`);
    await app.claimVoiceLink(app.getDeps(), actor, "post");
    await call(app.connected, id, {});
    return { id, agent: ticket.agent, end: () => call(app.finish, id, { by: "coach", seconds: 25 }) };
  };
  const home = async () => (await call(app.home)) as HomeView;
  const edit = (rule: (doc: UserDoc) => UserDoc) => app.getStores().store.update(actor, (doc) => ({ doc: rule(doc), result: null }));
  const read = async () => (await app.getStores().store.read(actor))!;
  return { take, home, read, edit };
}
async function tool(token: string, told: object = TOLD, secret = SECRET) {
  const response = await app.save(post("/api/hooks/voice/x", { call_token: token, ...told }, { authorization: `Bearer ${secret}`, origin: null }), { params: Promise.resolve({}) });
  return { status: response.status, body: await response.json() };
}

it("saves what was said, shows it on home, and says the model's rest and the stored plan", async () => {
  const { take, home, read } = await person();
  const { agent, end } = await take();
  expect(agent).toMatchObject({
    greeting: "Hi Meera, this is Maaya, your AI gym buddy. How was your day, and which sets and reps did you do on abs day?",
    variables: { call_style: "short", day_name: "abs day", short_answer: FIXED },
  });
  const say = "That was tough, so keep the evening slow and sleep well. Tomorrow is push day, starting with push-ups at 7:00 PM.";
  expect(await tool(agent.callToken)).toEqual({ status: 200, body: { ok: true, say } });
  // Asked for the same again: the saved answer, and no second question to the model.
  expect(await tool(agent.callToken)).toEqual({ status: 200, body: { ok: true, say } });
  expect(model.ask).toHaveBeenCalledTimes(1);
  expect(JSON.parse(model.ask.mock.calls[0]![0].input)).toEqual({ day: "Abs day", plan: ["crunch", "plank", "leg_raise"], sets: TOLD.sets_and_reps, feeling: TOLD.feeling });
  await end();
  expect((await home()).shortCall).toEqual({ name: "Abs day", logged: [{ name: "Crunches", amounts: "3 sets of 15" }, { name: "Plank", amounts: "3 holds of 30 seconds" }] });
  const doc = await read();
  expect(doc.workouts.find(({ state, log }) => state === "done" && log?.source === "voice")?.log).toMatchObject({ felt: "hard" });
  // The words are kept nowhere, only what was read from them.
  for (const text of [JSON.stringify(doc), JSON.stringify(lines())]) expect(text).not.toMatch(/Three sets of 15|that was hard/);
});

it("a correction in the same call takes the place of the first numbers", async () => {
  const { take, home } = await person();
  const { agent } = await take();
  await tool(agent.callToken);
  model.ask.mockResolvedValue({ ...HEARD, entries: [{ move: "crunch", said: "crunches", amounts: [12, 12] }] });
  await tool(agent.callToken, { ...TOLD, sets_and_reps: "No, two sets of 12 crunches" });
  expect((await home()).shortCall?.logged).toEqual([{ name: "Crunches", amounts: "2 sets of 12" }]);
});

it.each([
  ["the model does not answer", () => model.ask.mockImplementation(async () => {
    // The one that the app has loaded for this test.
    const { DomainError } = await import("@/domain/errors");
    throw new DomainError("UPSTREAM");
  }), []],
  ["the sentence is not only about rest", () => model.ask.mockResolvedValue({ ...HEARD, advice: "Eat 30 grams of protein and rest." }), ["Crunches", "Plank"]],
  ["the numbers were not said", () => model.ask.mockResolvedValue({ ...HEARD, advice: "", entries: [{ move: "crunch", said: "crunches", amounts: [50, 50, 50] }] }), []],
])("our own sentence with the stored plan when %s", async (_, set, logged) => {
  set();
  const { take, home } = await person();
  const { agent } = await take();
  expect(await tool(agent.callToken)).toEqual({ status: 200, body: { ok: true, say: FIXED } });
  expect((await home()).shortCall?.logged.map(({ name }) => name)).toEqual(logged);
});

it("pain comes before the log and the advice", async () => {
  const { take, home, read } = await person();
  const { agent } = await take();
  const mild = await tool(agent.callToken, { ...TOLD, feeling: "My knee hurts" });
  expect(mild.body).toMatchObject({ ok: false, say: expect.stringContaining("Where does it hurt") });
  expect(model.ask).not.toHaveBeenCalled();
  expect((await home()).shortCall?.logged).toEqual([]);
  const urgent = await tool(agent.callToken, { ...TOLD, feeling: "I have chest pain" });
  expect(urgent.body.say).toContain("112");
  expect((await read()).restUntil).toBeDefined();
});

it("each take begins without the numbers of the one before", async () => {
  const { take, home } = await person();
  for (let i = 0; i < 2; i++) {
    const { agent, end } = await take();
    expect((await home()).shortCall?.logged).toEqual([]);
    await tool(agent.callToken);
    await end();
  }
});

it("only the agent, with the token of a running call, and only in a short call", async () => {
  const { take } = await person();
  const { agent } = await take();
  expect((await tool(agent.callToken, TOLD, "wrong")).status).toBe(401);
  expect((await tool("no-such-token")).status).toBe(404);
  const bad = { sets_and_reps: { a: 1 }, feeling: ["x"] };
  expect((await tool(agent.callToken, bad)).body).toEqual({ ok: true, say: FIXED });
  expect(model.ask).not.toHaveBeenCalled();
});

describe("when nothing of today is logged", () => {
  const SQUATS = { sets_and_reps: "Two sets of 8 squats", feeling: "It was easy" };
  const HEARD_SQUATS = { felt: "easy", pain_area: null, advice: "Nicely done, now have a quiet evening and sleep well.", entries: [{ move: "squat", said: "squats", amounts: [8, 8] }] };
  /** Somebody with an own account, 8:30 PM, with the workout of 7 PM still open. */
  const real = async (now = "2026-12-26T15:00:00.000Z") => {
    vi.setSystemTime(new Date(now));
    model.ask.mockResolvedValue(HEARD_SQUATS);
    const one = await person("sample_beginner");
    const { id } = (await one.home()).next!;
    await one.edit((doc) => ({
      ...doc, kind: "real", profile: { ...doc.profile!, language: { code: "en", mix: false } },
      workouts: doc.workouts.map((item) => (item.id === id ? { ...item, startAt: "2026-12-26T13:30:00.000Z" } : item)),
    }));
    return { ...one, id, workout: async () => (await one.read()).workouts.find((workout) => workout.id === id)! };
  };

  it("the coach asks, saves the sets, and the workout is done", async () => {
    const { take, home, workout, read } = await real();
    expect(await home()).toMatchObject({ canTell: true, demo: false });
    const { id, agent, end } = await take();
    expect(agent).toMatchObject({ greeting: expect.stringMatching(/did you get (?:your workout in|to train today)\?$/), variables: { workout_status: "not_logged", call_style: "save", short_answer: expect.stringMatching(/^I did not get your sets/) } });
    const { body } = await tool(agent.callToken, SQUATS);
    expect(body).toEqual({ ok: true, say: expect.stringMatching(/^Your sets are saved\. Nicely done, now have a quiet evening and sleep well\. Tomorrow is your next workout, starting with .+ at 7:00 PM\.$/) });
    expect(await workout()).toMatchObject({ state: "done", log: { source: "voice", felt: "easy", entries: [{ exerciseId: "squat", sets: [{ reps: 8 }, { reps: 8 }] }] } });
    await end();
    expect(await home()).not.toHaveProperty("canTell");
    expect(await home()).not.toHaveProperty("shortCall");
    // Nobody rings a second time for the same workout.
    expect((await read()).calls.filter((call) => call.kind === "post_workout" && call.state === "scheduled" && call.workoutId === id)).toEqual([]);
  });

  it("a correction in the same call counts, and one that is not understood changes nothing", async () => {
    const { take, workout } = await real();
    const { agent } = await take();
    await tool(agent.callToken, SQUATS);
    model.ask.mockResolvedValue({ ...HEARD_SQUATS, entries: [{ move: "squat", said: "squats", amounts: [6, 6] }] });
    expect((await tool(agent.callToken, { ...SQUATS, sets_and_reps: "No, two sets of 6 squats" })).body.ok).toBe(true);
    expect((await workout()).log?.entries[0]?.sets).toEqual([{ reps: 6 }, { reps: 6 }]);
    model.ask.mockResolvedValue({ ...HEARD_SQUATS, entries: [] });
    expect((await tool(agent.callToken, { ...SQUATS, sets_and_reps: "Hm, some more" })).body).toEqual({ ok: false, say: "I did not get the change. You can make it in the app." });
    expect((await workout()).log?.entries[0]?.sets).toEqual([{ reps: 6 }, { reps: 6 }]);
  });

  it("without a number that was said, the workout stays open and the coach says so", async () => {
    const { take, workout } = await real();
    const { agent } = await take();
    model.ask.mockResolvedValue({ ...HEARD_SQUATS, entries: [{ move: "squat", said: "squats", amounts: [50] }] });
    expect((await tool(agent.callToken, SQUATS)).body).toEqual({ ok: false, say: expect.stringMatching(/^I did not get your sets, so please log them in the app\./) });
    expect(await workout()).toMatchObject({ state: "planned" });
    expect(await workout()).not.toHaveProperty("log");
  });

  it("pain comes first, and nothing is saved", async () => {
    const { take, workout } = await real();
    const { agent } = await take();
    expect((await tool(agent.callToken, { ...SQUATS, feeling: "My knee hurts" })).body).toMatchObject({ ok: false, say: expect.stringContaining("Where does it hurt") });
    expect(await workout()).not.toHaveProperty("log");
  });

  it("sets that were counted in the app are never replaced by a memory", async () => {
    const { take, home, edit, id, workout } = await real();
    const at = new Date().toISOString();
    await edit((doc) => ({ ...doc, sets: [...doc.sets, { id: crypto.randomUUID(), workoutId: id, exerciseId: "squat", source: "typed", startedAt: at, endedAt: at, reps: 10, perRep: [], faultyReps: {} }] }));
    expect(await home()).not.toHaveProperty("canTell");
    await expect(take()).rejects.toThrow();
    expect(await workout()).not.toHaveProperty("log");
  });

  it("in the morning the coach speaks about today, and home offers nothing before the start", async () => {
    const { take, home, edit, id } = await real("2026-12-26T03:30:00.000Z");
    expect(await home()).not.toHaveProperty("canTell");
    await edit((doc) => ({ ...doc, workouts: doc.workouts.map((item) => (item.id === id ? { ...item, state: "in_progress" } : item)) }));
    expect(await home()).toMatchObject({ canTell: true });
    const { agent } = await take();
    model.ask.mockResolvedValue({ ...HEARD_SQUATS, advice: "" });
    expect((await tool(agent.callToken, SQUATS)).body.say).toContain("Take it easy today, and sleep at your usual time.");
    expect(JSON.parse(model.ask.mock.calls[0]![0].input)).toMatchObject({ early: true });
  });
});
