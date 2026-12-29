import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDictate } from "@/adapters/sarvam/fake";
import { memoryRateStore, memoryUserStore } from "@/adapters/memory/stores";
import type { TalkRequest } from "@/contracts/talk";
import { DomainError } from "@/domain/errors";
import { buildPersona } from "@/dummy/personas";
import type { Signs } from "@/ports/pain-sense";
import { getHome } from "@/services/home";
import { report } from "@/services/pain";
import { startSession } from "@/services/session";
import { hearTalk, speakTalk, talk } from "@/services/talk";
import { decide } from "@/services/workouts";

const QUIET: Signs = { pain: 0, faint: 0 };
const GOOD = { understood: "", say: "Ready when you are.", action: "none", day: null, time: null, felt: null, entries: [] };
const NOW = "2026-12-26T03:30:00.000Z";
const audio = new Uint8Array([1, 2]);

const speaksEnglish: typeof buildPersona = (id, ctx) => {
  const doc = buildPersona(id, ctx);
  return { ...doc, profile: doc.profile && { ...doc.profile, language: { code: "en", mix: false } } };
};

let actor: { kind: "user"; userId: string };
let deps: ReturnType<typeof makeDeps>;
function makeDeps() {
  return {
    store: memoryUserStore(), rate: memoryRateStore(), clock: () => NOW, ids: () => randomUUID(), people: speaksEnglish,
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
  it("answers in Hindi when somebody writes Hindi, as text, because there is no voice for it", async () => {
    deps.model.ask.mockRejectedValue(new DomainError("UPSTREAM"));
    const { say: words, line } = await say("मुझे कुछ बताओ");
    expect([words, line]).toEqual([expect.stringMatching(/\p{Script=Devanagari}/u), null]);
  });
  it("gives the checked sentence with a signed line, and changes nothing", async () => {
    const before = await deps.store.read(actor);
    expect(await say("Hi")).toEqual({ say: GOOD.say, askPain: null, propose: null, line: { display: GOOD.say, speech: GOOD.say, lang: "en-IN", sig: `en-IN:${GOOD.say}` } });
    expect(deps.model.ask).toHaveBeenCalledWith(expect.objectContaining({ job: "talk", effort: "fast", freedom: 0.3, waitMs: 8_000 }));
    expect(await deps.store.read(actor)).toEqual(before);
  });
  it("asks the model once more after an empty reply, and never a third time", async () => {
    const empty = { ...GOOD, say: " " };
    deps.model.ask.mockResolvedValueOnce(empty);
    expect(await say("Hi")).toMatchObject({ say: GOOD.say });
    expect(deps.model.ask.mock.calls.map(([asked]) => asked.waitMs)).toEqual([8_000, 4_000]);
    deps.model.ask.mockClear().mockResolvedValue(empty);
    expect(await say("Hi")).toMatchObject({ say: expect.stringContaining("I am here"), propose: null });
    expect(deps.model.ask).toHaveBeenCalledTimes(2);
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
  it("does not ask again after a no, and never lets the model speak about it", async () => {
    expect(await say("my knee hurts", { painAsked: true })).toMatchObject({ say: "Good that nothing hurts. What did you do today?", askPain: null, propose: null });
    expect(deps.painSense.signsIn).not.toHaveBeenCalled();
  });
  it("still offers a card for the sets in such words", async () => {
    deps.model.ask.mockResolvedValue({ ...GOOD, action: "log", entries: [{ move: "squat", said: "squats", unit: "reps", numbers: [10], weights_kg: [] }] });
    expect(await say("squats 10, my knee hurts a bit", { painAsked: true })).toMatchObject({ askPain: null, propose: { kind: "log" } });
  });
  it("asks about urgent words once, and after a no only gives a card or a fixed sentence", async () => {
    const words = "squats 10, 10, 8, and I almost fell";
    expect(await say(words)).toMatchObject({ say: "Did something hurt?", askPain: "somewhere" });
    expect(deps.model.ask).not.toHaveBeenCalled();
    const entries = [{ move: "squat", said: "squats", unit: "reps", numbers: [10, 10, 8], weights_kg: [] }];
    for (const action of ["log", "none", "pain"]) {
      deps.model.ask.mockResolvedValue({ ...GOOD, action, entries });
      expect(await say(words, { painAsked: true })).toMatchObject({ say: "Here is what I heard. Is this right?", askPain: null, propose: { kind: "log" } });
    }
    deps.model.ask.mockResolvedValue(GOOD);
    expect(await say("I almost fell in tree pose", { painAsked: true })).toMatchObject({ say: "Okay. If it comes back, stop and rest. What did you do today?", askPain: null, propose: null });
    deps.model.ask.mockClear();
  });
  it("offers to skip also when the model is down", async () => {
    deps.model.ask.mockRejectedValue(new DomainError("UPSTREAM"));
    const answer = await say("Okay, skip it");
    expect(answer).toMatchObject({ propose: { kind: "skip" } });
    expect(answer).not.toHaveProperty("isDown");
  });
  it("asks about pain for an unknown workout too", async () => {
    expect(await say("my knee hurts", { workoutId: randomUUID() })).toMatchObject({ askPain: "knee" });
    expect(deps.model.ask).not.toHaveBeenCalled();
  });
  it.each(["Nothing hurts", "No pain today"])("has no question for \"%s\"", async (words) => {
    expect(await say(words)).toMatchObject({ say: GOOD.say, askPain: null });
  });
  it("still asks about pain when the model is down", async () => {
    deps.model.ask.mockRejectedValue(new DomainError("UPSTREAM"));
    expect(await say("Hi")).toMatchObject({ say: "I am a bit slow right now.", isDown: true, askPain: null, propose: null, line: { lang: "en-IN" } });
    deps.painSense.signsIn.mockResolvedValue({ pain: 1, faint: 0 });
    const hurt = await say("Hi");
    expect(hurt).toMatchObject({ askPain: "somewhere" });
    expect(hurt).not.toHaveProperty("isDown");
  });
  it("does not ask what hurt after a plain question that no model could judge, or that one took for pain", async () => {
    deps.painSense.signsIn.mockRejectedValue(new DomainError("UPSTREAM"));
    for (const words of ["Is my squat form perfect now?", "How many squats did you see?", "मेरा स्क्वाट कैसा है?", "என் ஸ்குவாட் எப்படி இருக்கு?"]) expect(await say(words), words).toMatchObject({ askPain: null });
    for (const words of ["Is my squat okay, my knee feels weird?", "my knee", "I feel sick", "என் முட்டி", "मेरा घुटना"]) expect(await say(words), words).toMatchObject({ askPain: expect.any(String) });
    deps.painSense.signsIn.mockResolvedValue(QUIET);
    deps.model.ask.mockResolvedValue({ ...GOOD, action: "pain" });
    expect(await say("How many squats did you see?")).toMatchObject({ askPain: null });
    expect(await say("it went wrong somehow")).toMatchObject({ askPain: "somewhere" });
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

describe("while the person rests after an urgent report", () => {
  beforeEach(async () => {
    await report(deps, actor, { area: "other", urgent: true, source: "log" });
    deps.model.ask.mockResolvedValue({ ...GOOD, say: "We can do a lighter session now. What time works for you?", action: "move", day: "today", time: "20:00" });
  });
  it.each(["Can I train again today?", "What do I do today?", "Change my time to 8 tonight", "aaj workout karna hai", "இன்னைக்கு workout பண்ணலாமா?", "I did squats 10, 10"])("says so in fixed words, without the model: %s", async (words) => {
    const { restUntil } = await getHome(deps, actor);
    const answer = await say(words);
    expect(answer).toMatchObject({ say: `You are resting until ${restUntil}, so there is no workout before that. Ask a doctor before you train again.`, propose: null, askPain: null });
    expect(answer.line).toMatchObject({ lang: "en-IN" });
    expect(deps.model.ask).not.toHaveBeenCalled();
  });
  it("still asks about pain", async () => {
    expect(await say("my chest hurts")).toMatchObject({ askPain: "somewhere" });
    deps.painSense.signsIn.mockResolvedValue({ pain: 0, faint: 1 });
    expect(await say("Everything is spinning")).toMatchObject({ askPain: "somewhere" });
  });
  it("makes no card from a recording", async () => {
    expect((await hearTalk(deps, actor, { workoutId: null, audio, type: "audio/wav" })).draft).toBeNull();
  });
});

describe("a short answer", () => {
  const you = (text: string) => ({ who: "you" as const, text });
  const maaya = (text: string) => ({ who: "maaya" as const, text });
  const entry = (move: string, said: string, ...numbers: number[]) => ({ move, said, unit: "reps", numbers, weights_kg: [] });
  const history = [you("I did squats"), maaya("How many did you do?")];
  it.each([
    ["the numbers turned around", { ...GOOD, action: "log", entries: [entry("squat", "squats", 8, 10)] }],
    ["another move and no action", { ...GOOD, entries: [entry("push_up", "push-ups", 10), entry("squat", "squats", 8)] }],
    ["all moves of today", { ...GOOD, action: "log", entries: [entry("push_up", "Knee push-up", 10, 8), entry("squat", "Squat", 10, 8), entry("glute_bridge", "Glute bridge", 12, 12), entry("plank", "Plank", 20)] }],
  ])("with numbers alone is about the one move, when the model gives %s", async (_, answer) => {
    deps.model.ask.mockResolvedValue(answer);
    const { propose } = await say("10 and 8", { history });
    expect(propose).toMatchObject({ kind: "log", entries: [{ exerciseId: "squat", check: false, sets: [{ reps: 10, check: false }, { reps: 8, check: false }] }] });
    expect(propose).toHaveProperty("entries.length", 1);
  });
  it("offers the time of her question after a yes, whatever the model gives", async () => {
    // It is 9 in the morning here.
    for (const answer of [GOOD, { ...GOOD, action: "move", day: "today", time: "20:30" }, { ...GOOD, action: "move", day: "tomorrow", time: "07:00" }]) {
      deps.model.ask.mockResolvedValue(answer);
      for (const words of ["yes", "Yes, please."]) {
        expect(await say(words, { history: [you("Can we do it later?"), maaya("Shall we do it at 8 PM today?")] })).toMatchObject({ propose: { kind: "move", to: { day: "today", time: "20:00" } } });
      }
    }
  });
  it("with a yes goes to the pain sense only after a question about how they are", async () => {
    deps.painSense.signsIn.mockResolvedValue({ pain: 1, faint: 0 });
    for (const question of ["Shall we start?", "I changed it. Is it right now? [card: your sets]"]) expect(await say("yes", { history: [maaya(question)] })).toMatchObject({ askPain: null });
    expect(deps.painSense.signsIn).not.toHaveBeenCalled();
    for (const question of ["Do you feel fine?", "Are you okay?", "Does anything hurt?", "Did something hurt?"]) expect(await say("yes", { history: [maaya(question)] })).toMatchObject({ askPain: "somewhere" });
    expect(await say("I will try", { history: [maaya("Shall we start?")] })).toMatchObject({ askPain: "somewhere" });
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
    // The urgent one of two.
    deps.dictate.listen.mockResolvedValueOnce({ ...heard, text: "my knee hurts", transcript: "my chest hurts" });
    expect((await hear()).words).toBe("my chest hurts");
  });
  it.each(["my chest hurts", "my knee hurts"])("keeps a pain after letter 600: %s", async (pain) => {
    const heard = await fakeDictate.listen({} as never);
    for (const count of [58, 59, 60, 65, 71, 90, 130]) {
      deps.dictate.listen.mockResolvedValueOnce({ ...heard, text: `${"squats 10, ".repeat(count)}${pain} and then planks` });
      const { words } = await hear();
      expect(words.length).toBeLessThanOrEqual(600);
      expect(words).toContain(pain);
      expect(words).toMatch(/^squats 10/);
    }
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
    expect(hit.mock.calls.map(([name]) => name)).toEqual(["talk-speech", "talk-speech-person", "speeches"]);
  });
});
