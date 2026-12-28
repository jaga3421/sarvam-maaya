import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { FormRequest } from "@/contracts/forms";
import { TalkRequest } from "@/contracts/talk";

const accepts = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) => schema.safeParse(value).success;

it("takes the words for one page of the setup", () => {
  const form = { page: "about", words: "I am Asha", timeZone: "Asia/Kolkata" };
  expect(accepts(FormRequest, form)).toBe(true);
  for (const wrong of [{ page: "plan" }, { words: "  " }, { words: "a".repeat(601) }, { extra: 1 }]) expect(accepts(FormRequest, { ...form, ...wrong })).toBe(false);
});

it("takes one turn of the chat, with an open card", () => {
  const log = { workoutId: randomUUID(), felt: null, entries: [{ exerciseId: "squat", sets: [{ reps: 10 }, { reps: 8, weightKg: 6 }] }] };
  const turn = { words: "the last one was 7", history: [{ who: "maaya", text: "Is this right?" }], workoutId: null, log, painAsked: false };
  expect(accepts(TalkRequest, turn)).toBe(true);
  expect(accepts(TalkRequest, { ...turn, log: null })).toBe(true);
  for (const wrong of [
    { words: "" }, { history: Array(9).fill(turn.history[0]) }, { workoutId: "x" }, { painAsked: undefined },
    { log: { ...log, entries: [{ exerciseId: "nothing_we_know", sets: [] }] } }, { log: { ...log, entries: [{ exerciseId: "squat", sets: [{ reps: 201 }] }] } },
  ]) expect(accepts(TalkRequest, { ...turn, ...wrong })).toBe(false);
});
