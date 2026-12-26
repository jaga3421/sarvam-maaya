import { expect, it } from "vitest";
import type { MoveView } from "@/contracts/calls";
import type { DraftEntry } from "@/contracts/logs";
import type { SecondReading } from "@/contracts/reading";
import { hearSets, readRows, rowsOf } from "@/features/log/rows";
import { entriesOf, markDoubts } from "@/features/log/second-look";

const move = (exerciseId: string, more: Partial<MoveView> = {}) => ({ exerciseId, name: exerciseId, sets: 2, reps: 10, eachSide: false, ...more }) as MoveView;
const EMPTY = rowsOf({ items: [move("push_up"), move("curl", { weightKg: 5 })], type: "calisthenics" }, {});
const first = (exerciseId: string, reps: number[], weightKg: number | null = null): DraftEntry =>
  ({ exerciseId, said: exerciseId, check: false, sets: reps.map((n) => ({ reps: n, holdSeconds: null, weightKg, check: false })) });
const second = (...moves: [string | null, number[], number?][]): SecondReading => ({
  felt: null, pain: null,
  moves: moves.map(([exerciseId, reps, weightKg = null]) => ({ exerciseId, said: "x", sets: reps.map((n) => ({ reps: n, holdSeconds: null, weightKg })) })),
});
const heard = (...entries: DraftEntry[]) => entries.reduce(hearSets, EMPTY);
const amounts = (rows: typeof EMPTY) => rows.map(({ sets }) => sets.map(({ amount }) => amount));

it("changes nothing when both readings agree", () => {
  const rows = heard(first("push_up", [10, 8]), first("curl", [12], 5));
  expect(markDoubts(rows, [first("push_up", [10, 8]), first("curl", [12], 5)], second(["push_up", [10, 8]], ["curl", [12]]))).toEqual(rows);
});
it("marks another number and offers it, and keeps the one in the box", () => {
  const entry = first("push_up", [10, 8, 7]);
  const rows = markDoubts(heard(entry), [entry], second(["push_up", [10, 7]]));
  expect(amounts(rows)).toEqual([["10", "8", "7"], ["", ""]]);
  expect(rows[0]!.sets.map(({ isUnsure, said }) => [isUnsure, said?.amount])).toEqual([[false, undefined], [true, "7"], [true, undefined]]);
  expect(readRows(rows).entries).toEqual(readRows(heard(entry)).entries);
});
it("offers another weight, a set and a move that only the second one found", () => {
  const entry = first("curl", [12], 5);
  const rows = markDoubts(heard(entry), [entry], second(["curl", [12, 10], 6], ["squat", [20]]));
  expect(rows[1]!.sets.map(({ said }) => said)).toEqual([{ amount: "12", weight: "6" }, { amount: "10", weight: "6" }]);
  expect(rows[2]).toMatchObject({ exerciseId: "squat", sets: [{ amount: "", said: { amount: "20" } }] });
  expect(readRows(rows).entries).toHaveLength(1);
});
it("leaves alone what the person has touched", () => {
  const entry = first("push_up", [10, 8]);
  const typed = heard(entry).map((row, i) => (i === 0 ? { ...row, sets: row.sets.map((set, n) => (n === 0 ? { ...set, amount: "9", from: "typed" as const } : set)) } : row));
  const rows = markDoubts(typed, [entry], second(["push_up", [11, 8]]));
  expect(rows).toEqual(typed);
  const planned = EMPTY.map((row) => ({ ...row, sets: row.sets.map((set) => ({ ...set, amount: "10" })) }));
  expect(markDoubts(planned, [], second(["push_up", [11]]))).toEqual(planned);
});
it("marks everything of a move that the second reading does not have, and ignores names we do not know", () => {
  const entry = first("push_up", [10, 8]);
  const rows = markDoubts(heard(entry), [entry], second([null, [50]]));
  expect(rows[0]!.sets.every(({ isUnsure }) => isUnsure)).toBe(true);
  expect(rows).toHaveLength(2);
});
it("fills a typed note as questions only", () => {
  const entries = entriesOf(second(["push_up", [10, 8]], [null, [50]], ["curl", []]));
  expect(entries.map(({ exerciseId }) => exerciseId)).toEqual(["push_up", null]);
  const rows = entries.reduce(hearSets, EMPTY);
  expect(rows[0]!.sets).toMatchObject([{ amount: "10", isUnsure: true }, { amount: "8", isUnsure: true }]);
  expect(rows).toHaveLength(2);
});
