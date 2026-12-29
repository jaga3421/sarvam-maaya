import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallTicket, FinishSaved, Line } from "@/contracts/calls";
import type { Choice, Effect, Script, Step } from "@/contracts/script";
import type { CallOutcome } from "@/domain/types";
import { startSession } from "@/live/call-session";
import { HURTS, scriptedEngine, type ScriptHost } from "@/live/engines/scripted";
import type { CallEngine, EngineEvents } from "@/live/engines/types";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const line = (text: string): Line => ({ display: text, speech: text, lang: "en-IN", sig: text });
const YES: Choice = { label: "Yes", effect: { kind: "decide", decision: { action: "confirm" } }, next: "bye" };
const EASY: Choice = { label: "Easy", effect: { kind: "felt", felt: "easy" }, next: "bye" };
const script: Script = {
  start: "hello",
  steps: [
    { id: "hello", say: [line("Hello"), line("Again")], choices: [], next: "ask" },
    { id: "ask", say: [line("Okay?")], choices: [YES, EASY], next: null },
    { id: "bye", say: [line("Bye")], choices: [], next: null },
  ],
};
const TICKET: CallTicket = { callId: "c", kind: "pre_workout", maxSeconds: 180, engine: "scripted", language: "en", script };
const CLIP = { duration: 1 } as AudioBuffer;

function setUp(options: { clip?: AudioBuffer | null; load?: ScriptHost["load"]; hasPlayer?: boolean; later?: ScriptHost["later"]; ticket?: CallTicket } = {}) {
  const { clip = CLIP, hasPlayer = true } = options;
  let stopClip = () => {};
  const player = {
    play: vi.fn(() => new Promise<void>((resolve) => {
      stopClip = resolve;
      setTimeout(resolve, 1000);
    })),
    stop: vi.fn(() => stopClip()), level: () => 0.5,
  };
  const act = vi.fn(async (effect: Effect): Promise<Partial<CallOutcome> | null> =>
    effect.kind === "felt" ? { felt: effect.felt } : effect.kind === "decide" ? { decision: "confirmed" } : { pain: { area: "knee", urgent: false } });
  const steps: string[] = [];
  const load = vi.fn(options.load ?? (async () => clip));
  const engine = scriptedEngine({ player: hasPlayer ? player : null, load, act, ...(options.later && { later: options.later }), show: (step: Step) => void steps.push(step.id) });
  const said: string[] = [];
  const ended = vi.fn();
  const on: EngineEvents = { state: () => {}, connected: vi.fn(), line: ({ who, text }) => void said.push(`${who}: ${text}`), level: vi.fn(), changed: () => {}, ended };
  return { engine, player, act, steps, said, ended, on, load, start: (signal = new AbortController().signal) => engine.start(options.ticket ?? TICKET, on, signal) };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it("plays the lines in order, waits at the question, and ends after the last line", async () => {
  const { start, steps, said, ended, engine, on } = setUp();
  await start();
  expect(on.connected).toHaveBeenCalledTimes(1);
  await pass(5_000);
  expect(steps).toEqual(["hello", "ask"]);
  expect(said).toEqual(["coach: Hello", "coach: Again", "coach: Okay?"]);
  await pass(60_000);
  expect(ended).not.toHaveBeenCalled();
  void engine.choose(YES);
  await pass(1_100);
  expect(said.slice(-2)).toEqual(["you: Yes", "coach: Bye"]);
  expect(ended.mock.calls).toEqual([[{ by: "coach", outcome: { decision: "confirmed", source: "taps" } }]]);
});

it("shows the words for their reading time when no sound comes", async () => {
  for (const options of [{ clip: null }, { hasPlayer: false }, { load: async () => Promise.reject(new Error("402")) }]) {
    const { start, steps, load } = setUp(options);
    await start();
    await pass(3_900);
    expect(steps).toEqual(["hello"]);
    await pass(200);
    expect(steps).toEqual(["hello", "ask"]);
    if (options.hasPlayer === false) expect(load).not.toHaveBeenCalled();
  }
});

it("waits 4 seconds for a slow sound, then shows the words", async () => {
  const { start, steps } = setUp({ load: () => new Promise(() => {}) });
  await start();
  await pass(2 * (4_000 + 2_000) - 100);
  expect(steps).toEqual(["hello"]);
  await pass(200);
  expect(steps).toEqual(["hello", "ask"]);
});

it("loads two lines at a time", async () => {
  const waiting: (() => void)[] = [];
  const { start, load } = setUp({ load: () => new Promise((resolve) => waiting.push(() => resolve(CLIP))) });
  await start();
  await pass(0);
  expect(load).toHaveBeenCalledTimes(2);
  waiting[0]!();
  await pass(0);
  expect(load.mock.calls.map(([{ display }]) => display)).toEqual(["Hello", "Again", "Okay?"]);
});

it("a tap stops the coach, and only the first tap counts", async () => {
  const { start, engine, player, act, steps } = setUp();
  await start();
  await pass(2_100);
  expect(steps.at(-1)).toBe("ask");
  void engine.choose(YES);
  void engine.choose(EASY);
  expect(player.stop).toHaveBeenCalled();
  await pass(0);
  expect(act).toHaveBeenCalledTimes(1);
  // The question is gone, so this tap came too late.
  void engine.choose(EASY);
  await pass(5_000);
  expect(act).toHaveBeenCalledTimes(1);
  void engine.choose(YES);
  expect(act).toHaveBeenCalledTimes(1);
});

it("stays at the question when nothing was saved", async () => {
  const { start, engine, act, steps, ended } = setUp();
  act.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(null);
  await start();
  await pass(3_500);
  await engine.choose(YES);
  await engine.choose(YES);
  expect([steps.at(-1), ended.mock.calls.length]).toEqual(["ask", 0]);
  await engine.choose(YES);
  expect(steps.at(-1)).toBe("bye");
});

it("pain ends the call at any time, and a closed question lets it go on", async () => {
  const { start, engine, act, ended, steps } = setUp();
  act.mockResolvedValueOnce(null);
  await start();
  await engine.choose(HURTS);
  expect(steps).toEqual(["hello", "ask"]);
  await engine.choose(HURTS);
  expect(ended.mock.calls).toEqual([[{ by: "coach", outcome: { pain: { area: "knee", urgent: false }, source: "taps" } }]]);
});

it("hanging up ends it once, with what was answered", async () => {
  const { start, engine, player, ended } = setUp();
  await start();
  await pass(3_500);
  await engine.choose(EASY);
  await engine.stop();
  await engine.stop();
  await pass(10_000);
  expect(player.stop).toHaveBeenCalled();
  expect(ended.mock.calls).toEqual([[{ by: "user", outcome: { felt: "easy", source: "taps" } }]]);
});

// The session around an engine.

const saved = {} as FinishSaved;
function setUpSession(engineFor?: (ticket: CallTicket) => CallEngine | null | Promise<CallEngine | null>) {
  const { engine } = setUp();
  const host = {
    answer: vi.fn(async (_body: { mic: string; fallbackFrom?: string }): Promise<CallTicket> => TICKET),
    connected: vi.fn(async () => {}), finish: vi.fn(async (_body: unknown) => saved), engineFor: engineFor ?? (() => engine),
  };
  const on = { state: vi.fn(), line: vi.fn(), level: vi.fn(), changed: vi.fn(), live: vi.fn(), wrapUp: vi.fn(), over: vi.fn() };
  return { host, on, engine, start: () => startSession(host, "granted", on, new AbortController()) };
}

it("says when the time is nearly up, then ends the call and finishes once", async () => {
  const { host, on, start } = setUpSession();
  start();
  await pass(159_000);
  expect(on.wrapUp).not.toHaveBeenCalled();
  await pass(1_500);
  expect(on.wrapUp).toHaveBeenCalledTimes(1);
  await pass(20_000);
  expect(on.over.mock.calls).toEqual([[{ by: "timeout", outcome: { source: "taps" } }]]);
  expect(host.finish.mock.calls).toEqual([[{ by: "timeout", seconds: 180, outcome: { source: "taps" } }]]);
  await pass(300_000);
  expect(host.finish).toHaveBeenCalledTimes(1);
});

it("steps down when an engine does not start", async () => {
  const broken: CallEngine = { kind: "voice_agent", start: () => Promise.reject(new Error("limit")), setMuted() {}, stop: async () => {} };
  const { engine } = setUp();
  const { host, on, start } = setUpSession((ticket) => (ticket.engine === "voice_agent" ? broken : engine));
  host.answer.mockResolvedValueOnce({ ...TICKET, engine: "voice_agent", agent: {} } as unknown as CallTicket);
  start();
  await pass(0);
  expect(host.answer.mock.calls).toEqual([[{ mic: "granted" }], [{ mic: "granted", fallbackFrom: "voice_agent" }]]);
  expect(on.live).toHaveBeenCalledTimes(1);
  expect(on.over).not.toHaveBeenCalled();
});

it("answers again when the reply got lost, but not when the call is closed", async () => {
  const lost = setUpSession();
  lost.host.answer.mockRejectedValueOnce({ retryable: true });
  lost.start();
  await pass(0);
  expect(lost.on.live).toHaveBeenCalledTimes(1);

  const closed = setUpSession();
  const problem = { retryable: false, code: "CALL_CLOSED" };
  closed.host.answer.mockRejectedValue(problem);
  closed.start();
  await pass(0);
  expect(closed.host.answer).toHaveBeenCalledTimes(1);
  expect(closed.on.over.mock.calls).toEqual([[{ by: "error", problem }]]);
  expect(closed.host.finish).not.toHaveBeenCalled();
});

it("hanging up before the answer arrives still finishes the call on the server", async () => {
  const { host, on, start } = setUpSession();
  let arrive = (_ticket: CallTicket) => {};
  host.answer.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
  start().hangUp();
  expect(on.over).toHaveBeenCalledTimes(1);
  expect(host.finish).not.toHaveBeenCalled();
  arrive(TICKET);
  await pass(0);
  expect(host.finish.mock.calls).toEqual([[{ by: "user", seconds: 0 }]]);
  expect(on.live).not.toHaveBeenCalled();
});

it("hands the finish over once, also when the page goes away right after it", async () => {
  const { host, start } = setUpSession();
  const session = start();
  await pass(0);
  session.leave();
  session.leave();
  await pass(10_000);
  expect(host.finish.mock.calls).toEqual([[{ by: "user", seconds: 0, outcome: { source: "taps" } }]]);
});

it("leaving while the answer is on its way tells the server at once, and again when the answer arrives", async () => {
  const { host, on, start } = setUpSession();
  let arrive = (_ticket: CallTicket) => {};
  host.answer.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
  start().leave();
  expect(host.finish).toHaveBeenCalledTimes(1);
  arrive(TICKET);
  await pass(0);
  expect(host.finish).toHaveBeenCalledTimes(2);
  expect(on.live).not.toHaveBeenCalled();
});

it("plays nothing after the call is over, also when a sound arrives late", async () => {
  const waiting: (() => void)[] = [];
  const { start, engine, player } = setUp({ load: () => new Promise((resolve) => waiting.push(() => resolve(CLIP))) });
  await start();
  await pass(0);
  await engine.stop();
  waiting.forEach((arrive) => arrive());
  await pass(60_000);
  expect(player.play).not.toHaveBeenCalled();
});

it("ends once when its signal is aborted, also before the start", async () => {
  const during = setUp();
  const stop = new AbortController();
  await during.start(stop.signal);
  stop.abort();
  await during.engine.stop();
  expect(during.ended.mock.calls).toEqual([[expect.objectContaining({ by: "user" })]]);

  const before = setUp();
  await before.start(AbortSignal.abort());
  expect(before.ended.mock.calls).toEqual([[{ by: "user" }]]);
  const stopped = setUp();
  await stopped.engine.stop();
  await stopped.start();
  expect(stopped.ended.mock.calls).toEqual([[{ by: "user" }]]);
  expect(before.load).not.toHaveBeenCalled();
  expect(stopped.load).not.toHaveBeenCalled();
});

const LIVE = { ...TICKET, engine: "voice_agent", agent: {} } as unknown as CallTicket;
const liveEngine = () => {
  const engine: CallEngine = {
    kind: "voice_agent", setMuted() {}, stop: async () => {},
    start: vi.fn(async (_ticket, on, signal) => {
      on.connected("interaction-1");
      signal.addEventListener("abort", () => on.ended({ by: "user" }));
    }),
  };
  return engine;
};

it.each(["hangUp", "leave"] as const)("%s while the voice file loads: the call ends at once and never begins", async (way) => {
  const engine = liveEngine();
  let arrive = () => {};
  const { host, on, start } = setUpSession(() => new Promise((resolve) => (arrive = () => resolve(engine))));
  host.answer.mockResolvedValue(LIVE);
  const session = start();
  await pass(0);
  session[way]();
  expect(on.over.mock.calls).toEqual([[{ by: "user" }]]);
  expect(host.finish).toHaveBeenCalledWith({ by: "user", seconds: 0 });
  arrive();
  await pass(1_000);
  expect(engine.start).not.toHaveBeenCalled();
  expect(host.answer).toHaveBeenCalledTimes(1);
  expect(on.live).not.toHaveBeenCalled();
});

it("a voice file that cannot load leads to the script, and with no connection at all to an end", async () => {
  const { engine } = setUp();
  const load = (ticket: CallTicket) => (ticket.engine === "voice_agent" ? Promise.reject(new Error("offline")) : engine);
  const online = setUpSession(load);
  online.host.answer.mockResolvedValueOnce(LIVE);
  online.start();
  await pass(0);
  expect(online.host.answer).toHaveBeenLastCalledWith({ mic: "granted", fallbackFrom: "voice_agent" });
  expect(online.on.live).toHaveBeenCalledTimes(1);

  const offline = setUpSession(load);
  offline.host.answer.mockResolvedValueOnce(LIVE).mockRejectedValue({ retryable: true });
  offline.start();
  await pass(0);
  expect(offline.on.over.mock.calls).toEqual([[{ by: "error", problem: { retryable: true } }]]);
  expect(offline.host.finish).toHaveBeenCalledWith({ by: "error", seconds: 0 });
});

it("what the person told on the screen goes with the end of a live call", async () => {
  const { host, start } = setUpSession(() => liveEngine());
  host.answer.mockResolvedValue(LIVE);
  const session = start();
  await pass(2_000);
  const told = { pain: { area: "knee", urgent: true }, source: "taps" } as const;
  session.hangUp(told);
  expect(host.finish.mock.calls).toEqual([[{ by: "user", seconds: 2, outcome: told }]]);
});

it("sends the words of a live call with its end, and none of a call that went on by script", async () => {
  const talk = (fails: boolean): CallEngine => ({
    kind: "voice_agent", setMuted() {}, stop: async () => {},
    async start(_, events, signal) {
      events.line({ who: "you", text: "It was hard." });
      if (fails) throw new Error("timeout");
      events.connected();
      signal.addEventListener("abort", () => events.ended({ by: "user" }));
    },
  });
  const { engine } = setUp();
  for (const fails of [false, true]) {
    const { host, on, start } = setUpSession((ticket) => (ticket.engine === "voice_agent" ? talk(fails) : engine));
    host.answer.mockResolvedValueOnce({ ...TICKET, engine: "voice_agent", agent: {} } as unknown as CallTicket);
    const session = start();
    await pass(0);
    session.leave();
    await pass(0);
    expect(on.line).toHaveBeenCalledWith({ who: "you", text: "It was hard." });
    expect(host.finish).toHaveBeenCalledTimes(1);
    expect((host.finish.mock.calls[0]![0] as { transcript?: unknown }).transcript).toEqual(fails ? undefined : [{ who: "you", text: "It was hard." }]);
  }
});

describe("ideas that are still being written", () => {
  const withIdeas = (text: string): Step => ({ id: "bye", say: [line(text)], choices: [], next: null, hasIdeas: true });
  const ticket: CallTicket = { ...TICKET, engine: "scripted", ideasLater: true, script: { ...script, steps: [...script.steps.slice(0, 2), withIdeas("Bye")] } };
  const after = (ms: number, steps: Step[]) => () => new Promise<Step[]>((resolve) => setTimeout(() => resolve(steps), ms));
  const toTheEnd = async (ms: number) => {
    const all = setUp({ ticket, later: after(ms, [withIdeas("Have a banana. Bye")]) });
    await all.start();
    await pass(5_000);
    void all.engine.choose(YES);
    return all;
  };
  it("are told when they came during the call", async () => {
    const { said } = await toTheEnd(3_000);
    await pass(500);
    expect(said.at(-1)).toBe("coach: Have a banana. Bye");
  });
  it("are waited for at the step that needs them, and no other tap counts then", async () => {
    const { said, engine, act } = await toTheEnd(6_000);
    await pass(500);
    void engine.choose(YES);
    expect(said.at(-1)).toBe("you: Yes");
    await pass(1_000);
    expect(said.at(-1)).toBe("coach: Have a banana. Bye");
    expect(act).toHaveBeenCalledTimes(1);
  });
  it("are left out after two and a half seconds", async () => {
    const { said, ended } = await toTheEnd(60_000);
    await pass(2_400);
    expect(said.at(-1)).toBe("you: Yes");
    await pass(200);
    expect(said.at(-1)).toBe("coach: Bye");
    await pass(5_000);
    expect(ended).toHaveBeenCalledTimes(1);
  });
  it("never hold up something that hurts", async () => {
    const { ended, engine } = await toTheEnd(60_000);
    await pass(500);
    void engine.choose(HURTS);
    await pass(100);
    expect(ended).toHaveBeenCalledWith({ by: "coach", outcome: expect.objectContaining({ pain: { area: "knee", urgent: false } }) });
  });
});
