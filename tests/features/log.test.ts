import { expect, it } from "vitest";
import type { MoveView } from "@/contracts/calls";
import type { DraftEntry, DraftSet } from "@/contracts/logs";
import { LogRequest } from "@/contracts/workouts";
import { hearSets, isSameLog, type MoveRow, readRows, rowsOf, saySets } from "@/features/log/rows";

const move = (exerciseId: string, more: Partial<MoveView> = {}): MoveView =>
  ({ exerciseId, name: exerciseId, sets: 2, reps: 10, eachSide: false, steps: [], cue: "", formCheck: "not_yet", ...more }) as MoveView;
const PUSH = move("push_up", { variant: "knee" });
const PLANK = move("plank", { reps: undefined, holdSeconds: 15 });
const CURL = move("curl", { weightKg: 5 });
const plan = (...items: MoveView[]) => ({ items, type: "calisthenics" as const });
const amounts = ({ sets }: MoveRow) => sets.map((set) => set.amount);

it("starts from what was done and leaves the rest of the plan empty", () => {
  const rows = rowsOf(plan(PUSH, PLANK, CURL), { push_up: [{ reps: 9 }], plank: [{ holdSeconds: 15 }, { holdSeconds: 12 }, { holdSeconds: 10 }] });
  expect(rows.map(amounts)).toEqual([["9", ""], ["15", "12", "10"], ["", ""]]);
  expect(rows[2]!.sets[0]).toEqual({ amount: "", weight: "5", isCounted: false, from: "plan" });
  expect(readRows(rows)).toEqual({ wrong: [], entries: [
    { exerciseId: "push_up", variant: "knee", sets: [{ reps: 9 }] },
    { exerciseId: "plank", sets: [{ holdSeconds: 15 }, { holdSeconds: 12 }, { holdSeconds: 10 }] },
  ] });
});

it("keeps the sets of a move that was taken out for pain", () => {
  const [plank, push] = rowsOf(plan(PLANK), { push_up: [{ reps: 9, variant: "knee" }] });
  expect(plank!.exerciseId).toBe("plank");
  expect(push).toMatchObject({ exerciseId: "push_up", variant: "knee", name: "Knee push-ups", planned: null });
  expect(rowsOf(plan(PLANK), { made_up: [{ reps: 1 }] })).toHaveLength(1);
});

it("marks a counted set, and has at most ten sets", () => {
  const [row] = rowsOf(plan(PUSH), { push_up: Array.from({ length: 12 }, () => ({ reps: 5, id: "a" })) });
  expect(row!.sets).toHaveLength(10);
  expect(row!.sets[0]!.isCounted).toBe(true);
});

const typed = (item: MoveView, amount: string, weight?: string): MoveRow => {
  const [row] = rowsOf(plan(item), {});
  return { ...row!, sets: [{ amount, weight: weight ?? row!.sets[0]!.weight, isCounted: false, from: "typed" }] };
};
it.each<[MoveView, string, string | undefined, string]>([
  [PUSH, "ten", undefined, "amount"], [PUSH, "10 reps", undefined, "amount"], [PUSH, "7.5", undefined, "amount"], [PUSH, "201", undefined, "amount"],
  [PUSH, "-1", undefined, "amount"], [PLANK, "1801", undefined, "amount"], [CURL, "10", "5 kg", "weight"], [CURL, "10", "201", "weight"],
])("refuses %o with %s", (item, amount, weight, part) => {
  expect(readRows([typed(item, amount, weight)]).wrong).toMatchObject([{ move: 0, set: 0, part }]);
});

it("reads decimals either way, and leaves out sets that did not happen", () => {
  expect(readRows([typed(PLANK, "12,5"), typed(CURL, "8", "7.5"), typed(PUSH, "0"), typed(CURL, " ", "x")])).toEqual({ wrong: [], entries: [
    { exerciseId: "plank", sets: [{ holdSeconds: 12.5 }] }, { exerciseId: "curl", sets: [{ reps: 8, weightKg: 7.5 }] },
  ] });
});

it("sends only what the route accepts", () => {
  const { entries } = readRows(rowsOf(plan(PUSH, CURL), { push_up: [{ reps: 9, id: "a", variant: "knee" }], curl: [{ reps: 8, weightKg: 5 }] }));
  expect(LogRequest.safeParse({ entries, source: "typed" }).error).toBeUndefined();
  expect(entries.map(({ sets }) => saySets(sets))).toEqual(["9", "8 × 5 kg"]);
});

it("compares two logs by what they say, not by the order of their fields", () => {
  const log = { entries: [{ exerciseId: "curl", sets: [{ reps: 8, weightKg: 5 }] }], felt: "easy" as const };
  expect(isSameLog(log, { felt: "easy", entries: [{ sets: [{ weightKg: 5, reps: 8 }], exerciseId: "curl" }] })).toBe(true);
  expect(isSameLog(log, { ...log, note: "" })).toBe(true);
  for (const other of [{ ...log, felt: "hard" as const }, { ...log, note: "Good" }, { ...log, entries: [{ exerciseId: "curl", sets: [{ reps: 8, weightKg: 6 }] }] }]) {
    expect(isSameLog(log, other)).toBe(false);
  }
});

const heardSet = (reps: number | null, more: Partial<DraftSet> = {}): DraftSet => ({ reps, holdSeconds: null, weightKg: null, check: false, ...more });
const entry = (exerciseId: string | null, sets: DraftSet[], check = false): DraftEntry => ({ exerciseId, said: "", sets, check });

it("fills empty and planned rows with what was heard, adds sets, and marks what is unsure", () => {
  const rows = rowsOf(plan(PUSH, PLANK), {});
  const planned = rows.map((row) => ({ ...row, sets: row.sets.map((set) => ({ ...set, amount: "10" })) }));
  for (const before of [rows, planned]) {
    const [push] = hearSets(before, entry("push_up", [heardSet(10), heardSet(8), heardSet(60, { check: true })]));
    expect(push!.sets).toMatchObject([{ amount: "10", from: "heard", isUnsure: false }, { amount: "8" }, { amount: "60", isUnsure: true }]);
  }
  expect(hearSets(rows, entry("push_up", [heardSet(10)], true))[0]!.sets[0]!.isUnsure).toBe(true);
  // A hold takes the seconds, never the reps.
  const [, plank] = hearSets(rows, entry("plank", [heardSet(null, { holdSeconds: 30 }), heardSet(30)]));
  expect(plank!.sets).toMatchObject([{ amount: "30", isUnsure: false }, { amount: "", isUnsure: true }]);
});

it("never replaces a number that was typed, done or counted, and asks instead", () => {
  const rows = rowsOf(plan(PUSH), { push_up: [{ reps: 10 }, { reps: 9, id: "a" }] });
  const [push] = hearSets(rows, entry("push_up", [heardSet(12), heardSet(9)]));
  expect(push!.sets).toEqual([{ ...rows[0]!.sets[0], said: { amount: "12", weight: "" } }, rows[0]!.sets[1]]);
  const [mine] = hearSets([typed(PUSH, "7")], entry("push_up", [heardSet(8)]));
  expect(mine!.sets[0]).toMatchObject({ amount: "7", from: "typed", said: { amount: "8" } });
  // A second note that agrees ends the question.
  expect(hearSets([mine!], entry("push_up", [heardSet(7)]))[0]!.sets[0]!.said).toBeUndefined();
});

it("asks when a second note says another number, and changes nothing by itself", () => {
  const once = hearSets(rowsOf(plan(PUSH), {}), entry("push_up", [heardSet(10), heardSet(9), heardSet(8)]));
  const [twice] = hearSets(once, entry("push_up", [heardSet(12)]));
  expect(twice!.sets).toEqual([{ ...once[0]!.sets[0], said: { amount: "12", weight: "" } }, ...once[0]!.sets.slice(1)]);
  expect(readRows([twice!]).entries[0]!.sets).toEqual([{ reps: 10 }, { reps: 9 }, { reps: 8 }]);
  // Another weight for the same number is a question too.
  const curls = hearSets(rowsOf(plan(CURL), {}), entry("curl", [heardSet(10, { weightKg: 3 })]));
  expect(hearSets(curls, entry("curl", [heardSet(10, { weightKg: 4 })]))[0]!.sets[0]).toMatchObject({ weight: "3", said: { amount: "10", weight: "4" } });
});

it("lets a second note fill what the first one left open, and make sure of the same number", () => {
  const once = hearSets(rowsOf(plan(PUSH), {}), entry("push_up", [heardSet(null), heardSet(9, { check: true })]));
  const [twice] = hearSets(once, entry("push_up", [heardSet(12), heardSet(9), heardSet(7)]));
  expect(twice!.sets).toMatchObject([{ amount: "12", isUnsure: false }, { amount: "9", isUnsure: false }, { amount: "7" }]);
  expect(twice!.sets.some(({ said }) => said)).toBe(false);
});

it("takes the weight that was said, and adds a move that is not in the plan", () => {
  const [curl] = hearSets(rowsOf(plan(CURL), {}), entry("curl", [heardSet(10, { weightKg: 3 })]));
  expect(curl!.sets[0]).toMatchObject({ amount: "10", weight: "3" });
  const rows = hearSets(rowsOf(plan(PUSH), {}), entry("squat", [heardSet(12, { weightKg: 5 })]));
  expect(rows[1]).toMatchObject({ exerciseId: "squat", name: "Squat", hasWeight: true, planned: null, sets: [{ amount: "12", weight: "5" }] });
  expect(hearSets(rows, entry(null, [heardSet(3)]))).toEqual(rows);
  expect(hearSets(rowsOf(plan(PUSH), {}), entry("push_up", Array.from({ length: 12 }, () => heardSet(1))))[0]!.sets).toHaveLength(10);
});

it("a weight alone goes to the sets that are there, and makes none", () => {
  const done = rowsOf(plan(CURL), { curl: [{ reps: 8 }, { reps: 8 }] });
  const count = done[0]!.sets.length;
  const [weighed, ...more] = hearSets(done, entry("curl", [heardSet(null, { weightKg: 10 })]));
  expect(more).toEqual([]);
  expect(weighed!.sets).toHaveLength(count);
  expect(weighed!.sets.slice(0, 2)).toEqual([{ amount: "8", weight: "10", isCounted: false, from: "heard", isUnsure: true }, { amount: "8", weight: "10", isCounted: false, from: "heard", isUnsure: true }]);
});

it("the same sets told again are not added, and only get their weight", () => {
  const done = rowsOf(plan(CURL), { curl: [{ reps: 8 }, { reps: 8 }] });
  const again = hearSets(done, entry("curl", [heardSet(8, { weightKg: 10 }), heardSet(8, { weightKg: 10 })]));
  expect(again).toHaveLength(1);
  expect(again[0]!.sets).toHaveLength(done[0]!.sets.length);
  expect(again[0]!.sets.slice(0, 2).map(({ amount, weight, said }) => [amount, weight, said])).toEqual([["8", "10", undefined], ["8", "10", undefined]]);
});

it("asks for the weight of every move with one, also after pain took it out", () => {
  const goblet = move("goblet_squat", { hasWeight: true });
  const [planned, gone] = rowsOf(plan(goblet), { curl: [{ reps: 8 }] });
  expect([planned!.hasWeight, gone!.hasWeight]).toEqual([true, true]);
  expect(rowsOf(plan(PUSH), {})[0]!.hasWeight).toBe(false);
  // A set that is still to come starts with the weight of the last one.
  expect(rowsOf(plan(goblet), { goblet_squat: [{ reps: 8, weightKg: 6 }] })[0]!.sets.map(({ weight }) => weight)).toEqual(["6", "6"]);
});
