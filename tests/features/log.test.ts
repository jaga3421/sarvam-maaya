import { expect, it } from "vitest";
import type { MoveView } from "@/contracts/calls";
import { LogRequest } from "@/contracts/workouts";
import { isSameLog, type MoveRow, readRows, rowsOf, saySets } from "@/features/log/rows";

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
  expect(rows[2]!.sets[0]).toEqual({ amount: "", weight: "5", isCounted: false });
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
  return { ...row!, sets: [{ amount, weight: weight ?? row!.sets[0]!.weight, isCounted: false }] };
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
