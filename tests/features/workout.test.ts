import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SetRequest } from "@/contracts/workouts";
import type { MoveView } from "@/contracts/calls";
import { simulatedSet } from "@/features/lab/simulated-set";
import { advance, currentMove, hasBegun, holdAt, lastSet, leftText, lastSkipped, type Progress, setsOf, START, weightOf } from "@/features/workout/progress";
import { markLeftovers } from "@/features/person";
import { clearProgress, dropLeftovers, hasKeptSets, readProgress, writeProgress } from "@/features/workout/storage";

const move = (exerciseId: string, more: Partial<MoveView> = {}): MoveView =>
  ({ exerciseId, name: exerciseId, sets: 2, reps: 10, eachSide: false, steps: [], cue: "", formCheck: "not_yet", ...more }) as MoveView;
const PUSH = move("push_up");
const PLANK = move("plank", { reps: undefined, holdSeconds: 20, sets: 1 });
const ITEMS = [PUSH, PLANK];
const NOW = 1_000_000;
const done = (from: Progress, item: MoveView, reps = 10) => advance(from, { type: "set", move: item, set: { reps }, now: NOW, restSeconds: 60 });

it("goes from set to set with a rest between, and on to the next move without one", () => {
  const one = done(START, PUSH);
  expect(currentMove(ITEMS, one)).toBe(0);
  expect(one.restUntil).toBe(NOW + 60_000);
  const two = done(advance(one, { type: "rested" }), PUSH, 8);
  expect(two.restUntil).toBeNull();
  expect(setsOf(two, "push_up")).toEqual([{ reps: 10 }, { reps: 8 }]);
  expect(currentMove(ITEMS, two)).toBe(1);
  expect(currentMove(ITEMS, done(two, PLANK))).toBe(-1);
});

it("skips a move and comes back to it with its sets", () => {
  const skipped = advance(done(START, PUSH), { type: "skip", exerciseId: "push_up" });
  expect(skipped.restUntil).toBeNull();
  expect(currentMove(ITEMS, skipped)).toBe(1);
  const back = advance(skipped, { type: "unskip", exerciseId: "push_up" });
  expect(currentMove(ITEMS, back)).toBe(0);
  expect(setsOf(back, "push_up")).toHaveLength(1);
});

it("copes with a move that the server takes out", () => {
  expect(currentMove([PLANK], done(START, PUSH))).toBe(0);
  expect(currentMove([], START)).toBe(-1);
});

it("forgets the first side when the move is skipped or its set is done", () => {
  const side = advance(START, { type: "side", seconds: 20 });
  expect(hasBegun(side)).toBe(true);
  expect(advance(side, { type: "skip", exerciseId: "plank" }).firstSide).toBeNull();
  expect(done(side, PLANK).firstSide).toBeNull();
});

it("takes over a set that another page saved once, and a typed one stays editable", () => {
  const sets = [
    { id: "a", exerciseId: "push_up", source: "simulated" as const, reps: 10 },
    { id: "b", exerciseId: "push_up", source: "typed" as const, reps: 9 },
  ];
  const synced = advance(START, { type: "synced", workout: { sets } as never });
  expect(synced.done).toEqual({ push_up: [{ key: "b", reps: 9 }, { id: "a", reps: 10 }] });
  expect(advance(synced, { type: "synced", workout: { sets } as never })).toBe(synced);
});

it("knows its own set again, and never brings back one that was taken back", () => {
  const mine = advance(START, { type: "set", move: PUSH, set: { reps: 10, key: "k", at: NOW }, now: NOW, restSeconds: 60 });
  const sets = [{ id: "k", exerciseId: "push_up", source: "typed" as const, reps: 10 }];
  expect(advance(mine, { type: "synced", workout: { sets } as never })).toBe(mine);
  const undone = advance(mine, { type: "undo" });
  expect(undone.undone).toEqual(["k"]);
  expect(advance(undone, { type: "synced", workout: { sets } as never })).toBe(undone);
});

it("times a hold by the clock: three seconds to get ready, then the target", () => {
  expect(holdAt(0, 0, 20)).toEqual({ phase: "ready", left: 3, held: 0 });
  expect(holdAt(0, 2_900, 20)).toMatchObject({ phase: "ready", left: 1 });
  expect(holdAt(0, 3_000, 20)).toEqual({ phase: "hold", left: 20, held: 0 });
  expect(holdAt(0, 12_500, 20)).toEqual({ phase: "hold", left: 11, held: 9 });
  expect(holdAt(0, 600_000, 20)).toEqual({ phase: "over", left: 0, held: 20 });
});

const kept = new Map<string, string>();
const storage = {
  get length() { return kept.size; }, key: (i: number) => [...kept.keys()][i] ?? null, getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key),
};
beforeEach(() => {
  kept.clear();
  vi.stubGlobal("localStorage", storage);
});
afterEach(() => vi.unstubAllGlobals());

it("keeps the progress of one workout, and starts over when it is damaged", () => {
  const progress = done(START, PUSH);
  writeProgress("w1", progress);
  expect([...kept.keys()]).toEqual(["maaya.workout.w1"]);
  expect(readProgress("w1")).toEqual(progress);
  expect(readProgress("w2")).toEqual(START);
  for (const broken of ["{", "[]", "{}", '{"done":{"push_up":3},"skipped":[]}', '{"done":{"push_up":[1]},"skipped":[]}']) {
    kept.set("maaya.workout.w1", broken);
    expect(readProgress("w1")).toEqual(START);
  }
});

it("keeps another workout until it is too old to confirm, clears what is over, and leaves the rest of the storage alone", () => {
  kept.set("something.else", "x");
  const clock = vi.spyOn(Date, "now").mockReturnValue(NOW);
  writeProgress("yesterday", done(START, PUSH));
  writeProgress("mine", START);
  expect(hasKeptSets("yesterday")).toBe(true);
  expect(hasKeptSets("mine")).toBe(false);
  clock.mockReturnValue(NOW + 49 * 3_600_000);
  writeProgress("mine", done(START, PUSH));
  clock.mockRestore();
  expect([...kept.keys()]).toEqual(["something.else", "maaya.workout.mine"]);
  clearProgress("mine");
  expect([...kept.keys()]).toEqual(["something.else"]);
  writeProgress("mine", START);
  clearProgress();
  expect([...kept.keys()]).toEqual(["something.else"]);
});

it("a new person never gets what the one before left, whichever comes first: reading, asking or writing", () => {
  for (const use of [() => readProgress("w1"), () => hasKeptSets("w1"), () => writeProgress("w2", START)]) {
    kept.clear();
    writeProgress("w1", done(START, PUSH));
    markLeftovers();
    use();
    expect(readProgress("w1")).toEqual(START);
    expect([...kept.keys()].filter((key) => key !== "maaya.workout.w2")).toEqual([]);
  }
  // Only once: what the new person does stays, also when the sign-in page gets to it late.
  writeProgress("w1", done(START, PUSH));
  dropLeftovers();
  expect(hasKeptSets("w1")).toBe(true);
});

it("reads back numbers and IDs only", () => {
  kept.set("maaya.workout.w1", JSON.stringify({ done: { push_up: [{ reps: 7, id: "a", variant: "knee", note: "my knee hurts", weightKg: "5" }] }, skipped: ["plank", 3], restUntil: "x", note: "pain" }));
  expect(readProgress("w1")).toEqual({ done: { push_up: [{ reps: 7, id: "a", variant: "knee" }] }, order: [], undone: [], skipped: ["plank"], restUntil: null, firstSide: null });
});

it("works without storage", () => {
  const off = () => { throw new Error("off"); };
  vi.stubGlobal("localStorage", { getItem: off, setItem: off, removeItem: off, key: off, length: 1 });
  expect(readProgress("w1")).toEqual(START);
  expect(() => (writeProgress("w1", START), clearProgress("w1"), clearProgress())).not.toThrow();
});

it.each([[10, 3, 0], [10, 1, 2], [200, 200, 0], [1, 0, 1], [7, 5, 7]])("a simulated set of %i has %i shallow and %i sagging, one entry for each rep", (reps, shallow, sagging) => {
  const set = simulatedSet({ reps, shallow, sagging }, {
    id: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", workoutId: "7f9619ff-8b86-4d01-b42d-00cf4fc964ff", move: { ...PUSH, variant: "knee" }, now: "2026-12-26T10:00:00.000Z",
  });
  const count = (fault: string) => set.perRep.filter(({ faults }) => (faults as string[]).includes(fault)).length;
  expect(set.perRep).toHaveLength(reps);
  expect([count("pushup.shallow"), count("pushup.hips_sag")]).toEqual([shallow, sagging]);
  expect(set.source).toBe("simulated");
  expect(SetRequest.safeParse(set).error).toBeUndefined();
});

it("takes back the last set or the first side, and never a counted set", () => {
  const undo = (from: Progress) => advance(from, { type: "undo" });
  const two = done(advance(done(START, PUSH), { type: "rested" }), PUSH, 8);
  expect(currentMove(ITEMS, two)).toBe(1);
  expect(lastSet(ITEMS, two)).toEqual({ move: PUSH, number: 2 });
  expect(setsOf(undo(two), "push_up")).toEqual([{ reps: 10 }]);
  expect(currentMove(ITEMS, undo(two))).toBe(0);
  expect(undo(done(START, PUSH)).restUntil).toBeNull();
  expect(undo(advance(two, { type: "side", seconds: 5 }))).toEqual(two);
  expect(undo(START)).toBe(START);
  const sets = [{ id: "a", exerciseId: "push_up", source: "simulated", reps: 5 }];
  const counted = advance(done(START, PUSH), { type: "synced", workout: { sets } as never });
  expect(lastSet(ITEMS, counted)).toEqual({ move: PUSH, number: 1 });
  expect(setsOf(undo(counted), "push_up")).toEqual([{ id: "a", reps: 5 }]);
  expect(lastSet(ITEMS, undo(counted))).toBeNull();
});

it("takes back what was done last, not what is last in the list", () => {
  const later = done(advance(START, { type: "skip", exerciseId: "push_up" }), PLANK);
  const all = done(done(advance(later, { type: "unskip", exerciseId: "push_up" }), PUSH), PUSH);
  expect(lastSet(ITEMS, all)).toEqual({ move: PUSH, number: 2 });
  expect(advance(all, { type: "undo" }).done).toEqual({ plank: [{ reps: 10 }], push_up: [{ reps: 10 }] });
  // Skipped or taken out since: its set stays in the log, and nothing older is offered.
  expect(lastSet(ITEMS, advance(all, { type: "skip", exerciseId: "push_up" }))).toBeNull();
  expect(lastSet([PLANK], all)).toBeNull();
  writeProgress("w1", all);
  expect(readProgress("w1").order).toEqual(["plank", "push_up", "push_up"]);
  // Kept by an older version of the page.
  kept.set("maaya.workout.w1", JSON.stringify({ ...all, order: undefined }));
  expect(readProgress("w1").order).toEqual(["plank", "push_up", "push_up"]);
  kept.set("maaya.workout.w1", JSON.stringify({ ...all, order: ["squat"] }));
  expect(readProgress("w1").order).toHaveLength(3);
});

it("finds the move that was skipped last and can still be done", () => {
  const skip = (from: Progress, exerciseId: string) => advance(from, { type: "skip", exerciseId });
  const both = skip(skip(START, "plank"), "push_up");
  expect(lastSkipped(ITEMS, both)).toBe(PUSH);
  // Taken out of the workout since, for pain.
  expect(lastSkipped([PLANK], both)).toBe(PLANK);
  expect(lastSkipped(ITEMS, START)).toBeUndefined();
});

it("rests more, also when the rest is over already, and says how much is left", () => {
  const one = done(START, PUSH);
  const more = advance(one, { type: "rest", until: NOW + 90_000 });
  expect(more.restUntil).toBe(NOW + 90_000);
  expect(leftText(ITEMS, more, NOW)).toBe("90 seconds of rest left. Then set 2 of 2.");
  expect(leftText(ITEMS, more, NOW + 89_500)).toBe("1 second of rest left. Then set 2 of 2.");
  expect(advance(advance(one, { type: "rested" }), { type: "rest", until: NOW + 5 }).restUntil).toBe(NOW + 5);
  expect(leftText(ITEMS, START, NOW)).toBe("This is set 1 of 2. Then 1 more move.");
  expect(leftText(ITEMS, advance(START, { type: "skip", exerciseId: "push_up" }), NOW)).toBe("This is set 1 of 1. It is the last move.");
  expect(leftText(ITEMS, START, NOW, 12)).toBe("12 seconds left.");
});

it("keeps the chosen weight for the next set and after a reload", () => {
  const curl = move("curl", { weightKg: 5, hasWeight: true });
  expect(weightOf(START, curl)).toBe(5);
  expect(weightOf(START, move("curl", { hasWeight: true }))).toBeNull();
  const lifted = advance(START, { type: "set", move: curl, set: { reps: 10, weightKg: 7.5 }, now: NOW, restSeconds: 60 });
  expect(weightOf(lifted, curl)).toBe(7.5);
  const chosen = advance(lifted, { type: "weight", exerciseId: "curl", weightKg: 4 });
  expect(weightOf(chosen, curl)).toBe(4);
  expect(weightOf(chosen, move("goblet_squat", { weightKg: 6 }))).toBe(6);
  writeProgress("w1", chosen);
  expect(readProgress("w1").weights).toEqual({ curl: 4 });
  // Nothing in the hands is an answer too.
  expect(weightOf(advance(chosen, { type: "weight", exerciseId: "curl", weightKg: 0 }), curl)).toBeNull();
  kept.set("maaya.workout.w1", JSON.stringify({ done: { curl: [{ reps: 7 }] }, skipped: [], weights: { curl: "heavy" } }));
  expect(readProgress("w1")).not.toHaveProperty("weights");
});
