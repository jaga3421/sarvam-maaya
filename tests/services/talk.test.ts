import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDictate } from "@/adapters/sarvam/fake";
import { memoryRateStore, memoryUserStore } from "@/adapters/memory/stores";
import type { TalkRequest } from "@/contracts/talk";
import { DomainError } from "@/domain/errors";
import { buildPersona } from "@/dummy/personas";
import type { Signs } from "@/ports/pain-sense";
import { getHome } from "@/services/home";
import { startSession } from "@/services/session";
import { hearTalk, speakTalk, talk } from "@/services/talk";
import { decide } from "@/services/workouts";

const QUIET: Signs = { pain: 0, faint: 0 };
const GOOD = { understood: "", say: "Ready when you are.", action: "none", day: null, time: null, felt: null, entries: [] };
const NOW = "2026-12-26T03:30:00.000Z";
const audio = new Uint8Array([1, 2]);

let actor: { kind: "user"; userId: string };
let deps: ReturnType<typeof makeDeps>;
function makeDeps() {
  return {
    store: memoryUserStore(), rate: memoryRateStore(), clock: () => NOW, ids: () => randomUUID(), people: buildPersona,
    appOrigin: "https://maaya.test", push: { send: async () => 201 },
    countForAddress: vi.fn(async (): Promise<unknown> => ({})), model: { ask: vi.fn() }, painSense: { signsIn: vi.fn(async () => QUIET) },
    lines: { sign: ({ lang, speech }: { lang: string; speech: string }) => `${lang}:${speech}`, isOurs: ({ lang, speech, sig }: { lang: string; speech: string; sig: string }) => sig === `${lang}:${speech}` },
    voices: ["en-IN"], dictate: { listen: vi.fn(fakeDictate.listen) }, speech: { speak: vi.fn(async () => audio) },
  };
}
beforeEach(async () => {
  deps = makeDeps();
  deps.model.ask.mockResolvedValue(GOOD);
  actor = { kind: "user", userId: (await startSession(deps, "sample_beginner")).userId };
});
const say = (words: string, more: Partial<TalkRequest> = {}) => talk(deps, actor, { words, history: [], workoutId: null, log: null, painAsked: false, ...more });
const nextId = async () => (await getHome(deps, actor)).next!.id;

describe("a turn", () => {
  it("gives the checked sentence with a signed line, and changes nothing", async () => {
    const before = await deps.store.read(actor);
    expect(await say("Hi")).toEqual({ say: GOOD.say, askPain: null, propose: null, line: { display: GOOD.say, speech: GOOD.say, lang: "en-IN", sig: `en-IN:${GOOD.say}` } });
    expect(deps.model.ask).toHaveBeenCalledWith(expect.objectContaining({ job: "talk", effort: "fast", freedom: 0.3, waitMs: 8_000 }));
    expect(await deps.store.read(actor)).toEqual(before);
  });
  it("has no line without a voice", async () => {
    deps.voices = [];
    expect((await say("Hi")).line).toBeNull();
  });
  it("asks about pain before any model, also when every limit is reached", async () => {
    vi.spyOn(deps.rate, "hit").mockResolvedValue(1_000_000);
    expect(await say("my chest hurts")).toMatchObject({ say: "Did something hurt?", askPain: "somewhere", propose: null });
    expect(await say("my knee hurts")).toMatchObject({ askPain: "knee" });
    expect([deps.model.ask, deps.painSense.signsIn].map((one) => one.mock.calls.length)).toEqual([0, 0]);
  });
  it("throws the answer away when the words sound like pain", async () => {
    deps.painSense.signsIn.mockResolvedValue({ pain: 0, faint: 1 });
    expect(await say("Woke up on the mat")).toMatchObject({ say: "Did something hurt?", askPain: "somewhere", propose: null });
  });
  it("does not ask again after a no", async () => {
    expect(await say("my knee hurts", { painAsked: true })).toMatchObject({ say: GOOD.say, askPain: null });
    expect(deps.painSense.signsIn).not.toHaveBeenCalled();
  });
  it("still asks about pain when the model is down", async () => {
    deps.model.ask.mockRejectedValue(new DomainError("UPSTREAM"));
    expect(await say("Hi")).toMatchObject({ say: "I am a bit slow right now.", isDown: true, askPain: null, propose: null, line: { lang: "en-IN" } });
    deps.painSense.signsIn.mockResolvedValue({ pain: 1, faint: 0 });
    const hurt = await say("Hi");
    expect(hurt).toMatchObject({ askPain: "somewhere" });
    expect(hurt).not.toHaveProperty("isDown");
  });
  it("refuses a workout of somebody else before anything is sent or counted", async () => {
    await expect(say("Hi", { workoutId: randomUUID() })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(deps.model.ask).not.toHaveBeenCalled();
    expect(deps.countForAddress).not.toHaveBeenCalled();
  });
  it("stops after 80 a day for one person, who is counted before the address and the app", async () => {
    for (let i = 0; i < 80; i++) await say("Hi");
    const counted: string[] = [];
    const hit = deps.rate.hit.bind(deps.rate);
    vi.spyOn(deps.rate, "hit").mockImplementation((name, who, seconds) => {
      counted.push(name);
      return hit(name, who, seconds);
    });
    await expect(say("Hi")).rejects.toMatchObject({ code: "RATE_LIMITED", details: { window: "day" } });
    expect(counted).toEqual(["talk"]);
    expect(deps.model.ask).toHaveBeenCalledTimes(80);
    actor = { kind: "user", userId: (await startSession(deps, "sample_beginner")).userId };
    deps.countForAddress.mockRejectedValue(new DomainError("RATE_LIMITED"));
    counted.length = 0;
    await expect(say("Hi")).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(counted).toEqual(["talk"]);
  });
});

describe("a recording", () => {
  const hear = (workoutId: string | null = null, sound = audio) => hearTalk(deps, actor, { workoutId, audio: sound, type: "audio/webm" });
  it("gives the words and a draft for the workout of today", async () => {
    const id = await nextId();
    const heard = await hear();
    expect(heard).toMatchObject({ words: "Push-ups 10, 8 and squats 12. It was hard.", workoutId: id, draft: { felt: "hard" } });
    expect(heard.draft!.entries.map(({ exerciseId }) => exerciseId)).toEqual(["push_up", "squat"]);
    expect(await hear(id)).toEqual(heard);
  });
  it("gives only the words when the workout cannot be logged", async () => {
    await decide(deps, actor, { workoutId: await nextId(), decision: { action: "skip" } });
    expect(await hear()).toMatchObject({ draft: null, workoutId: null });
  });
  it("cuts long words, and keeps a pain that only the first text names", async () => {
    const heard = await fakeDictate.listen({} as never);
    deps.dictate.listen.mockResolvedValueOnce({ ...heard, text: "a".repeat(700) });
    expect((await hear()).words).toHaveLength(600);
    deps.dictate.listen.mockResolvedValueOnce({ ...heard, text: "All fine.", transcript: "my knee hurts" });
    expect((await hear()).words).toBe("my knee hurts");
  });
  it("needs a sound, and stops after 80 a day", async () => {
    await expect(hear(null, new Uint8Array())).rejects.toMatchObject({ code: "UNSUPPORTED_MEDIA" });
    for (let i = 0; i < 80; i++) await hear();
    await expect(hear()).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(deps.dictate.listen).toHaveBeenCalledTimes(80);
  });
});

describe("the voice", () => {
  const line = { speech: "Hello.", lang: "en-IN", sig: "en-IN:Hello." };
  it("speaks only our own lines", async () => {
    expect(await speakTalk(deps, actor, line)).toBe(audio);
    await expect(speakTalk(deps, actor, { ...line, speech: "Anything else." })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(deps.speech.speak).toHaveBeenCalledTimes(1);
  });
  it("stops after 20 lines in 10 minutes", async () => {
    for (let i = 0; i < 20; i++) await speakTalk(deps, actor, line);
    await expect(speakTalk(deps, actor, line)).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });
  it("shares the count of the day with the lines of a call", async () => {
    const hit = vi.spyOn(deps.rate, "hit");
    await speakTalk(deps, actor, line);
    expect(hit.mock.calls.map(([name]) => name)).toEqual(["talk-speech", "speech-person", "speeches"]);
  });
});
