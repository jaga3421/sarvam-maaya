import { sarvamLanguageModel } from "@/adapters/sarvam/language-model";
import { ideasIn, KITCHENS, problemWithFood, problemWithStretch, type RawTips, type TipFacts } from "@/domain/tips";
import type { BodyArea, FoodPreference } from "@/domain/types";
import type { LanguageModel } from "@/ports/language-model";
import { writeTips } from "@/services/language";

/** The whole account may send 60 a minute, and the app uses the same account. */
const GAP_MS = 2_000;

const move = (name: string, amounts: string) => ({ name, amounts });
const WORKOUTS = {
  abs: [move("plank", "3 holds of 30 seconds"), move("glute bridges", "3 sets of 12")],
  push: [move("push-ups", "3 sets of 10"), move("floor presses", "3 sets of 10"), move("shoulder presses", "3 sets of 8")],
  legs: [move("squats", "3 sets of 12"), move("reverse lunges", "3 sets of 8 each side"), move("goblet squats", "3 sets of 10")],
  calisthenics: [move("knee push-ups", "2 sets of 10"), move("squats", "2 sets of 8"), move("plank", "2 holds of 15 seconds")],
  yoga: [move("Warrior II", "1 hold of 20 seconds each side"), move("tree pose", "1 hold of 15 seconds each side"), move("downward dog", "2 holds of 15 seconds")],
  resistance: [move("curls", "2 sets of 8"), move("bent-over rows", "2 sets of 8"), move("goblet squats", "2 sets of 8")],
};
const USES: Record<keyof typeof WORKOUTS, BodyArea[]> = {
  abs: ["back", "shoulder", "elbow", "hip"], push: ["shoulder", "elbow", "wrist", "neck"], legs: ["knee", "hip", "ankle", "back"],
  calisthenics: ["shoulder", "elbow", "wrist", "knee", "hip", "ankle", "back"], yoga: ["knee", "shoulder", "ankle", "hip", "wrist"],
  resistance: ["back", "elbow", "wrist", "shoulder", "knee", "hip", "ankle"],
};
type Case = [when: TipFacts["when"], type: keyof typeof WORKOUTS, now: string, startsAt: string, minutes: number, food: FoodPreference];
const CASES: Case[] = [
  ["before", "abs", "6:30 AM", "7:00 AM", 30, "veg"], ["before", "push", "5:30 PM", "7:00 PM", 90, "vegan"],
  ["before", "legs", "4:00 PM", "7:00 PM", 180, "non_veg"], ["before", "yoga", "8:00 AM", "8:20 AM", 20, "none"],
  ["before", "calisthenics", "8:00 AM", "7:00 PM", 660, "egg"], ["after", "abs", "7:45 AM", "7:00 AM", 0, "vegan"],
  ["after", "push", "8:30 PM", "7:30 PM", 0, "non_veg"], ["after", "legs", "7:45 PM", "7:00 PM", 0, "veg"],
  ["after", "yoga", "8:00 AM", "7:15 AM", 0, "egg"], ["after", "resistance", "1:15 PM", "12:30 PM", 0, "none"],
];

/** `pnpm sarvam:tips`: the coach's ideas for invented people, each asked twice, with the real model and our own checks. */
export async function main(env: Record<string, string | undefined>): Promise<number> {
  const key = env.SARVAM_API_KEY?.trim() || env.sarvam_key?.trim();
  if (!key) {
    console.log("The language model is not set up.");
    return 1;
  }
  const real = sarvamLanguageModel(key);
  // ONLY=0,3,5 asks for these alone.
  const cases = env.ONLY ? env.ONLY.split(",").map((at) => CASES[Number(at)]!) : CASES;
  let requests = 0;
  for (const one of cases) {
    const [when, type, now, startsAt, minutes, food] = one;
    const recent = { food: [] as string[], stretches: [] as string[] };
    // The second call must not repeat the first.
    for (let turn = 1; turn <= Number(env.TURNS ?? 2); turn++) {
      const facts: TipFacts = { when, type, now, startsAt, minutes, food, moves: WORKOUTS[type], uses: USES[type], recent: structuredClone(recent), kitchen: KITCHENS[(CASES.indexOf(one) + turn) % KITCHENS.length]! };
      let [input, raw] = ["", { food: [], stretches: [] } as RawTips];
      const model: LanguageModel = { ask: async (question) => {
        input = question.input;
        const reply = await real.ask({ ...question, waitMs: 20_000 });
        raw = ideasIn(reply);
        return reply;
      } };
      const startedAt = performance.now();
      requests++;
      const held = await writeTips(model, facts).catch(() => null);
      console.log(`\n${when} ${type} ${food}, ${minutes} min, call ${turn}: ${Math.round(performance.now() - startedAt)} ms, ${held ? `told ${JSON.stringify([held.food, held.stretches].map((tips) => tips.map((tip) => tip.say)))}` : "no reply"}\n  ${input}`);
      for (const tip of raw.food) console.log(`  food     ${problemWithFood(tip, facts) ?? "ok"}: ${tip.name}: ${tip.say}`);
      for (const tip of raw.stretches) console.log(`  stretch  ${problemWithStretch(tip) ?? "ok"}: ${tip.name}: ${tip.say} [${tip.loads.join()}]`);
      recent.food.push(...raw.food.map(({ name }) => name));
      recent.stretches.push(...raw.stretches.map(({ name }) => name));
      await new Promise((resolve) => setTimeout(resolve, GAP_MS));
    }
  }
  console.log(`\n${requests} requests`);
  return 0;
}
