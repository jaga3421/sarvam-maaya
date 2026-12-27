import { expect, it, vi } from "vitest";
import { memoryRateStore } from "@/adapters/memory/stores";
import { DomainError } from "@/domain/errors";
import { howTo } from "@/domain/library/how-to";
import { LIVE_LANGUAGES, problemWith } from "@/domain/library/own-language";
import type { LanguageCode, UserDoc } from "@/domain/types";
import { stepsInOwnLanguage } from "@/services/steps";

const actor = { kind: "user", userId: "one" } as const;
const { steps, cue } = howTo({ exerciseId: "squat" }, [])!;
const ENGLISH = [...steps, cue];
/** What Sarvam Translate gave on 27 December 2026. */
const BENGALI = ["পা কাঁধের সমান ফাঁক করে, পায়ের আঙুল সামান্য বাইরের দিকে করে বসুন।", "চেয়ারের উপর বসার মতো করে পিছনে এবং নিচে বসুন।", "পুরো পা দিয়ে ধাক্কা দিয়ে দাঁড়ান।"];

function setUp(translate: (text: string, language: string) => Promise<string>, code: LanguageCode = "bn", rate = memoryRateStore()) {
  const doc = { profile: { language: { code, mix: false }, equipment: [] }, workouts: [{ id: "w", items: [{ exerciseId: "squat", sets: 2 }] }] } as unknown as UserDoc;
  const translator = { translate: vi.fn(translate) };
  const ask = (exerciseId = "squat", workoutId = "w") =>
    stepsInOwnLanguage({ store: { read: async () => doc }, translator, rate, countForAddress: async () => {} }, actor, { workoutId, exerciseId });
  return { translator, ask };
}
const word = (text: string) => (BENGALI[ENGLISH.indexOf(text)] ?? "পিছনে বসুন, বুক উঁচু রাখুন।");
const good = async (text: string) => text.split("\n").map(word).join("\n");

it("translates the steps and the cue of the move in one request", async () => {
  const { translator, ask } = setUp(good);
  expect(await ask()).toEqual({ own: { steps: steps.map(word), cue: word(cue) } });
  expect(translator.translate.mock.calls).toEqual([[ENGLISH.join("\n"), "bn"]]);
});

it("asks again for a line that is wrong, alone, and takes nothing when it stays wrong", async () => {
  const mended = setUp(async (text) => (text.includes("\n") ? (await good(text)).replace(word(steps[1]!), "Sit down.") : good(text)));
  expect((await mended.ask()).own?.steps).toEqual(steps.map(word));
  expect(mended.translator.translate).toHaveBeenLastCalledWith(steps[1], "bn");
  // The elbow is in none of our lines here, so a translation that names it is refused.
  const wrong = setUp(async (text) => text.split("\n").map(() => "কনুই সোজা রাখুন।").join("\n"));
  expect(await wrong.ask()).toEqual({ own: null });
});

it("sends nothing for a language that has prepared texts, for English, or for a move of another workout", async () => {
  for (const code of ["ta", "en"] as const) {
    const { translator, ask } = setUp(good, code);
    expect(await ask()).toEqual({ own: null });
    expect(translator.translate).not.toHaveBeenCalled();
  }
  const { translator, ask } = setUp(good);
  await expect(ask("plank")).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(ask("squat", "other")).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(translator.translate).not.toHaveBeenCalled();
});

it("has a limit for one person in a day, and passes on that there is no answer", async () => {
  const { ask } = setUp(good);
  for (let i = 0; i < 60; i++) await ask();
  await expect(ask()).rejects.toMatchObject({ code: "RATE_LIMITED" });
  await expect(setUp(async () => { throw new DomainError("UPSTREAM"); }).ask()).rejects.toMatchObject({ code: "UPSTREAM" });
});

it("knows the letters and the joints of every language that is translated live", () => {
  const knees = { bn: "হাঁটু সোজা রাখুন।", mr: "गुडघे सरळ ठेवा.", gu: "ઘૂંટણ સીધા રાખો.", pa: "ਗੋਡੇ ਸਿੱਧੇ ਰੱਖੋ।", or: "ଆଣ୍ଠୁ ସିଧା ରଖନ୍ତୁ।", as: "আঁঠু পোন কৰি ৰাখক।" };
  for (const code of LIVE_LANGUAGES) {
    expect(problemWith(knees[code], "Keep your knees straight.", code), code).toBeNull();
    expect(problemWith(knees[code], "Keep your elbows straight.", code), code).toBe("other joints");
    expect(problemWith("Knees straight.", "Keep your knees straight.", code), code).not.toBeNull();
  }
});
