import { expect, it } from "vitest";
import type { MoveView } from "@/contracts/calls";
import type { DraftEntry } from "@/contracts/logs";
import { OpenLog, type TalkReply } from "@/contracts/talk";
import { readRows } from "@/features/log/rows";
import { cardRows, hasMissing, openLog, sayRow } from "@/features/talk/log-card";
import { reduce, START } from "@/features/talk/turns";

const ID = "3f2b8c1e-5d4a-4c6b-9e7f-0a1b2c3d4e5f";
const move = (exerciseId: string, more: Partial<MoveView> = {}): MoveView =>
  ({ exerciseId, name: exerciseId, sets: 3, reps: 10, eachSide: false, steps: [], cue: "", formCheck: "not_yet", ...more }) as MoveView;
const plan = { items: [move("push_up", { variant: "knee" }), move("squat"), move("curl", { weightKg: 5 }), move("plank", { reps: undefined, holdSeconds: 20 })], type: "calisthenics" as const };
const entry = (exerciseId: string | null, reps: (number | null)[], more: Partial<DraftEntry> = {}): DraftEntry =>
  ({ exerciseId, said: "a move", check: false, sets: reps.map((n) => ({ reps: n, holdSeconds: null, weightKg: null, check: n === null })), ...more });
const say = ({ rows }: ReturnType<typeof cardRows>) => Object.fromEntries(rows.flatMap((row) => (sayRow(row) ? [[row.exerciseId, sayRow(row)!.amounts]] : [])));

it("shows only what was done, with the weight of the plan", () => {
  const card = cardRows(plan, {}, [entry("push_up", [10, 8]), entry("curl", [9]), entry("plank", [], { sets: [{ reps: null, holdSeconds: 30, weightKg: null, check: false }] })]);
  expect(say(card)).toEqual({ push_up: "10, 8", curl: "9 × 5 kg", plank: "30 s" });
  expect(readRows(card.rows).entries[0]).toEqual({ exerciseId: "push_up", variant: "knee", sets: [{ reps: 10 }, { reps: 8 }] });
  expect(cardRows(plan, {}, []).rows.map(sayRow)).toEqual([null, null, null, null]);
});

it("keeps the sets of the guided workout, and what was said counts for its own move", () => {
  const done = { push_up: [{ reps: 9 }, { reps: 9 }, { reps: 9 }], squat: [{ reps: 12 }] };
  expect(say(cardRows(plan, done, []))).toEqual({ push_up: "9, 9, 9", squat: "12" });
  expect(say(cardRows(plan, done, [entry("push_up", [10, 8])]))).toEqual({ push_up: "10, 8", squat: "12" });
  const counted = cardRows(plan, { squat: [{ reps: 12, id: "a" }, { reps: 5 }] }, [entry("squat", [11, 7])]);
  expect(sayRow(counted.rows[1]!)).toEqual({ amounts: "12, 7", isUnsure: true });
});

it("a move that was taken out by hand does not come back with the next words", () => {
  const done = { squat: [{ reps: 12 }], push_up: [{ reps: 9 }] };
  const rows = cardRows(plan, done, []).rows.map((row) => (row.exerciseId === "squat" ? { ...row, sets: [] } : row));
  const log = openLog(ID, rows, "hard", done);
  expect(OpenLog.parse(log)).toEqual({ workoutId: ID, felt: "hard", entries: [{ exerciseId: "push_up", sets: [{ reps: 9 }] }, { exerciseId: "squat", sets: [] }] });
  const next = log.entries.map(({ exerciseId, sets }) => entry(exerciseId, sets.map(({ reps }) => reps!), { said: "" }));
  expect(say(cardRows(plan, done, next))).toEqual({ push_up: "9" });
});

it("asks for a number that was not clear", () => {
  const card = cardRows(plan, {}, [entry("push_up", [10, null]), entry("squat", [])]);
  expect(say(card)).toEqual({ push_up: "10, ?", squat: "?" });
  expect(hasMissing(card.rows)).toBe(true);
  expect(sayRow(card.rows[0]!)!.isUnsure).toBe(true);
  expect(hasMissing(cardRows(plan, {}, [entry("push_up", [10], { check: true })]).rows)).toBe(false);
});

it("puts a move without a name aside, and keeps it when something else is corrected", () => {
  const unknown = entry(null, [5]);
  expect(cardRows(plan, {}, [entry("squat", [9]), unknown]).unknown).toEqual([unknown]);
  const open = reduce(START, { type: "maaya", text: "Right?", proposal: { kind: "log", workoutId: ID, entries: [entry("squat", [9]), unknown], felt: null } });
  const reply: TalkReply = { say: "Changed.", line: null, askPain: null, propose: { kind: "log", workoutId: ID, entries: [entry("squat", [7])], felt: null } };
  const answered = { type: "answered" as const, reply, told: { words: "no, 7", draft: null, workoutId: ID, history: [] } };
  expect(reduce(open, answered).turns.at(-1)!.card!.proposal).toMatchObject({ entries: [{ exerciseId: "squat" }, { exerciseId: null }] });
  const cleared = reduce(open, { type: "log", log: open.log!, unknown: [] });
  expect(reduce(cleared, answered).turns.at(-1)!.card!.proposal).toMatchObject({ entries: [{ exerciseId: "squat" }] });
});
