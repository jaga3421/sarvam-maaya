import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryRateStore, memoryUsageStore, memoryUserStore } from "@/adapters/memory/stores";
import { DomainError } from "@/domain/errors";
import type { Call, CallKind, UserDoc, WorkoutLog } from "@/domain/types";
import { endedByVoice } from "@/domain/voice-tools";
import { buildPersona } from "@/dummy/personas";
import type { Question } from "@/ports/language-model";
import type { Actor } from "@/ports/store";
import type { VoiceResult } from "@/ports/voice";
import { collectResults, type ResultDeps } from "@/services/call-results";
import { startSession } from "@/services/session";

const NOW = "2026-12-26T14:00:00.000Z";
const WORDS = [{ who: "coach", text: "How did it feel?" }, { who: "you", text: "Romba kashtam, blue elephant" }] as const;
const NOTHING = { felt: null, pain_area: null, urgent: false, note: null };
const TOLD: VoiceResult = { interactionId: "20261226/abc", seconds: 70, told: { felt: "hard", pain_area: "none", question: "Can I swim?" } };

let deps: ResultDeps;
let actor: Actor & { kind: "user" };
let heard: unknown;
let asked: Question<unknown>[];
/** What the service answers, one after the other. */
let pulls: (VoiceResult | null | Error)[];
const waited: number[] = [];

beforeEach(async () => {
  heard = NOTHING;
  asked = [];
  pulls = [];
  waited.length = 0;
  deps = {
    store: memoryUserStore(), usage: memoryUsageStore(), rate: memoryRateStore(), clock: () => NOW, ids: () => randomUUID(), people: buildPersona,
    appOrigin: "https://maaya.test", push: { send: async () => 201 },
    model: { async ask(question) {
      asked.push(question);
      if (heard instanceof Error) throw heard;
      return question.reply.parse(heard);
    } },
    results: () => async () => {
      const next = pulls.shift() ?? null;
      if (next instanceof Error) throw next;
      return next;
    },
  };
  actor = { kind: "user", userId: (await startSession(deps, "sample_beginner")).userId };
});

const read = async () => (await deps.store.read(actor))!;
const edit = (rule: (doc: UserDoc) => UserDoc) => deps.store.update(actor, (doc) => ({ doc: rule(doc), result: null }));
const callOf = async () => (await read()).calls.find(({ id }) => id === "live")!;
/** A live call that has just ended. The workout of today is done before a second call, unless `log` is null. */
async function ended(kind: CallKind = "post_workout", { log = {}, more = {} }: { log?: Partial<WorkoutLog> | null; more?: Partial<Call> } = {}) {
  await edit((doc) => {
    const today = doc.workouts.find(({ state }) => state === "planned")!;
    const entries = today.items.map(({ exerciseId, variant, sets, reps, holdSeconds }) => ({
      exerciseId, ...(variant && { variant }), sets: Array.from({ length: sets }, () => (reps === undefined ? { holdSeconds: holdSeconds! } : { reps })),
    }));
    const done = { ...today, state: "done" as const, doneAt: NOW, log: { entries, source: "typed" as const, confirmedAt: NOW, ...log } };
    const call: Call = {
      id: "live", workoutId: today.id, kind, dueAt: NOW, state: "completed", attempt: 1, origin: "plan", engine: "voice_agent",
      answeredAt: "2026-12-26T13:57:00.000Z", connectedAt: "2026-12-26T13:57:05.000Z", endedAt: NOW, endedBy: "user", events: [], ...more,
    };
    return { ...doc, workouts: doc.workouts.map((item) => (item === today && log ? done : item)), calls: [...doc.calls, call] };
  });
  await deps.usage.reserve({ userId: actor.userId, callId: "live", minutes: 4, date: "2026-12-26", now: NOW, caps: { daily: 10, appDay: 60, build: 190, live: 4 } });
}
const hook = (input: object) => edit((doc) => endedByVoice(doc, { now: NOW, newId: () => randomUUID() }, doc.calls.find(({ id }) => id === "live")!, input));
const collect = (words: readonly { who: "coach" | "you"; text: string }[] = WORDS, during: () => Promise<unknown> = async () => {}) =>
  collectResults(deps, { userId: actor.userId, callId: "live", words }, async (seconds) => {
    waited.push(seconds);
    await during();
  });
const feltInLog = async () => {
  const { workoutId } = await callOf();
  return (await read()).workouts.find(({ id }) => id === workoutId)!.log?.felt;
};
/** Every amount of the workouts still ahead. */
const targets = async () => (await read()).workouts.filter(({ state }) => state === "planned").map(({ items }) => items.map(({ reps, holdSeconds }) => reps ?? holdSeconds));

describe("where the answer comes from", () => {
  it("the agent's own notes, which came in the meantime, are enough", async () => {
    await ended();
    expect(await collect(WORDS, () => hook({ felt: "hard" }))).toEqual({ from: "hook" });
    expect([waited, asked.length, pulls.length]).toEqual([[75], 0, 0]);
    expect((await callOf()).outcome).toEqual({ felt: "hard", source: "hook" });
  });

  it("the voice service, asked a second time when it does not know the call yet or fails, also gives the minutes", async () => {
    for (const first of [null, new DomainError("UPSTREAM")]) {
      await edit((doc) => ({ ...doc, calls: doc.calls.filter(({ id }) => id !== "live") }));
      await ended();
      const before = await targets();
      pulls = [first, TOLD];
      waited.length = 0;
      expect(await collect()).toEqual({ from: "pulled" });
      expect([waited, asked.length]).toEqual([[75, 60], 0]);
      expect(await callOf()).toMatchObject({ interactionId: "20261226/abc", outcome: { felt: "hard", note: "can i swim?", source: "pulled" } });
      expect(await deps.usage.totalMinutes()).toBe(2);
      expect(await feltInLog()).toBe("hard");
      if (first === null) expect(await targets()).not.toEqual(before);
      await edit((doc) => ({ ...doc, workouts: doc.workouts.map((item) => (item.state === "done" && item.log?.confirmedAt === NOW ? { ...item, state: "planned" as const } : item)) }));
      deps.usage = memoryUsageStore();
    }
  });

  it("the words of the call, when nothing else came back", async () => {
    await ended();
    heard = { ...NOTHING, felt: "hard", note: "Can I\nswim?" };
    expect(await collect()).toEqual({ from: "words" });
    expect(waited).toEqual([75, 60]);
    expect(asked).toMatchObject([{ job: "call-words", effort: "fast", input: "Coach: How did it feel?\nPerson: Romba kashtam, blue elephant" }]);
    expect((await callOf()).outcome).toEqual({ felt: "hard", note: "can i swim?", source: "client_transcript" });
    expect(await feltInLog()).toBe("hard");
    expect(await deps.usage.totalMinutes()).toBe(4);
    expect(JSON.stringify(await read())).not.toMatch(/elephant|kashtam/i);
  });

  it("the words too, without asking for the same notes again, when the notes do not say how it felt", async () => {
    await ended();
    pulls = [TOLD];
    heard = { ...NOTHING, felt: "easy" };
    expect(await collect(WORDS, () => hook({ felt: "none" }))).toEqual({ from: "words" });
    expect([waited, pulls.length]).toEqual([[75], 1]);
    expect(await feltInLog()).toBe("easy");
  });

  it.each<[string, readonly { who: "coach" | "you"; text: string }[]]>([
    ["no words", []], ["only the coach", [{ who: "coach", text: "Hello?" }]], ["silence", [{ who: "you", text: "  " }]],
  ])("nothing with %s", async (_, words) => {
    await ended();
    expect(await collect(words)).toEqual({ from: "nothing" });
    expect(asked).toEqual([]);
    expect(await callOf()).not.toHaveProperty("outcome");
  });

  it("nothing when the language model does not answer", async () => {
    await ended();
    heard = new DomainError("UPSTREAM");
    expect(await collect()).toEqual({ from: "nothing" });
    expect(await callOf()).not.toHaveProperty("outcome");
  });

  it("reads the words of one call once, however often its end is sent", async () => {
    await ended();
    expect((await Promise.all([collect(), collect()])).map(({ from }) => from).sort()).toEqual(["nothing", "words"]);
    expect(asked).toHaveLength(1);
  });

  it("does not wait for a service that cannot be asked", async () => {
    await ended();
    deps.results = () => null;
    heard = { ...NOTHING, felt: "hard" };
    expect(await collect()).toEqual({ from: "words" });
    expect(waited).toEqual([]);
  });
});

describe("only gaps are filled", () => {
  it("what the person chose in the log stays", async () => {
    await ended("post_workout", { log: { felt: "easy" } });
    const before = await targets();
    heard = { ...NOTHING, felt: "hard" };
    await collect();
    expect([await feltInLog(), await targets()]).toEqual(["easy", before]);
    expect((await callOf()).outcome).toMatchObject({ felt: "hard" });
  });

  it("what the coach saved during the call stays", async () => {
    await ended("post_workout", { more: { outcome: { pain: { area: "knee", urgent: false }, note: "is rice okay", source: "tool" } } });
    heard = { felt: "right", pain_area: "wrist", urgent: false, note: "something else" };
    await collect();
    expect((await callOf()).outcome).toEqual({ felt: "right", pain: { area: "knee", urgent: false }, note: "is rice okay", source: "tool" });
    expect((await read()).profile!.injuries.map(({ area }) => area)).not.toContain("wrist");
  });

  it("notes that come after the words were read change nothing that is there", async () => {
    await ended();
    heard = { ...NOTHING, felt: "hard" };
    await collect();
    await hook({ felt: "easy", question: "can i swim" });
    expect([await feltInLog(), (await callOf()).outcome]).toEqual(["hard", { felt: "hard", note: "can i swim", source: "client_transcript" }]);
  });

  it("a workout that was not done has no feeling", async () => {
    await ended("post_workout", { log: null });
    pulls = [TOLD];
    expect(await collect()).toEqual({ from: "pulled" });
    expect((await callOf()).outcome).toEqual({ note: "can i swim?", source: "pulled" });
  });

  it("the first call gives the feeling, and never moves the workout", async () => {
    await ended("pre_workout", { log: null });
    const before = (await read()).workouts;
    pulls = [{ interactionId: "x", told: { decision: "tomorrow", feeling: "a bit tired", felt: "hard" } }];
    expect(await collect()).toEqual({ from: "pulled" });
    expect((await callOf()).outcome).toEqual({ decision: "tomorrow", note: "a bit tired", source: "pulled" });
    expect((await read()).workouts).toEqual(before);
  });
});

describe("pain", () => {
  it("told in the call changes the plan as everywhere else", async () => {
    await ended();
    heard = { ...NOTHING, pain_area: "knee" };
    await collect();
    const doc = await read();
    expect(doc.profile!.injuries).toContainEqual(expect.objectContaining({ area: "knee", source: "call", cleared: false }));
    expect(doc.workouts.filter(({ state }) => state === "planned").flatMap(({ items }) => items.map(({ exerciseId }) => exerciseId))).not.toContain("squat");
    expect(doc).not.toHaveProperty("restUntil");
  });

  it.each([{ pain_area: "other", urgent: true }, { pain_area: null, urgent: true }])("that is urgent, %j, rests for a day and shows the advice, also after another report", async (pain) => {
    await ended("post_workout", { more: { outcome: { pain: { area: "wrist", urgent: false }, source: "taps" } } });
    heard = { ...NOTHING, ...pain };
    await collect();
    expect((await read()).restUntil).toBe("2026-12-27T14:00:00.000Z");
    expect((await callOf()).outcome).toEqual({ pain: { area: "other", urgent: true }, source: "client_transcript" });
    const { getActive } = await import("@/services/ring");
    expect((await getActive(deps, actor)).urgentCallId).toBe("live");
  });

  it("a word that is no place on the list saves nothing", async () => {
    await ended();
    heard = { ...NOTHING, pain_area: "toe" };
    await collect();
    expect((await read()).profile!.injuries).toEqual([]);
  });

  it("that is over has an example in the rules, beside one that began long ago and still hurts", async () => {
    await ended();
    await collect();
    const { rules } = asked[0]!;
    expect(rules).toContain('now it is completely fine" is over: null.');
    expect(rules).toContain('it still hurts" is not over: "shoulder".');
    expect(rules).toContain("When unsure whether it is over, it is pain.");
  });
});

it("logs none of the words, also when it fails", async () => {
  const logs = ["log", "info", "error", "warn"].map((name) => vi.spyOn(console, name as "log").mockImplementation(() => {}));
  await ended();
  heard = new DomainError("UPSTREAM");
  await collect();
  expect(logs.flatMap((log) => log.mock.calls)).toEqual([]);
  vi.restoreAllMocks();
});

describe("a call that was hung up while it was still connecting", () => {
  const unconnected = { more: { connectedAt: undefined } };
  it("counts one minute when the voice service knows no such call", async () => {
    await ended("post_workout", unconnected);
    await collect([]);
    expect(await deps.usage.totalMinutes()).toBe(1);
  });
  it.each<[string, () => Promise<unknown>, (VoiceResult | null | Error)[]]>([
    ["the voice service cannot be asked", () => ended("post_workout", unconnected), [null, new DomainError("UPSTREAM")]],
    ["the page did hear the coach", () => ended(), [null, null]],
  ])("keeps all its minutes when %s", async (_, begin, answers) => {
    await begin();
    pulls = answers;
    await collect([]);
    expect(await deps.usage.totalMinutes()).toBe(4);
  });
});
