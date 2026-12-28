import { expect, it } from "vitest";
import type { MoveView } from "@/contracts/calls";
import type { DraftEntry } from "@/contracts/logs";
import { OpenLog, type TalkReply } from "@/contracts/talk";
import { checkTalk, type RawTalk, talkFacts } from "@/domain/talk-turn";
import { readRows } from "@/features/log/rows";
import { cardRows, hasMissing, openLog, sayRow } from "@/features/talk/log-card";
import { reduce, START } from "@/features/talk/turns";
import { docOf, profileOf, workoutOn } from "../domain/build";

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

/** What the server really makes of the next words. */
function serverSays(log: OpenLog, words: string, ...told: [string, string, ...number[]][]): DraftEntry[] {
  const now = "2026-12-28T12:40:00.000Z";
  const today = workoutOn(ID, "2026-12-28");
  const doc = docOf(profileOf(), { workouts: [today] });
  const entries = told.map(([id, said, ...reps]) => ({ move: id, said, sets: reps.map((one) => ({ reps: one, seconds: null, weight_kg: null })) }));
  const raw: RawTalk = { say: "", action: "log", day: null, time: null, felt: null, entries };
  const { propose } = checkTalk(raw, doc, now, { words, history: [], log: OpenLog.parse(log), painAsked: false, about: today, facts: talkFacts(doc, now, today, "") });
  return propose?.kind === "log" ? propose.entries : [];
}

it("a counted move that was emptied by hand stays away after an answer of the server", () => {
  const done = { push_up: [{ reps: 6 }, { reps: 5 }] };
  const first = cardRows(plan, done, [entry("squat", [10, 10, 8])]).rows;
  const rows = first.map((row) => (row.exerciseId === "push_up" ? { ...row, sets: row.sets.map((set) => ({ ...set, amount: "", from: "typed" as const })) } : row));
  const card = cardRows(plan, done, serverSays(openLog(ID, rows, null, done), "no, the last one was 7", ["squat", "squats", 7]));
  expect(say(card)).toEqual({ squat: "10, 10, 7" });
  expect(hasMissing(card.rows)).toBe(false);
  // Said again, it is back.
  expect(say(cardRows(plan, done, serverSays(openLog(ID, card.rows, null, done), "push-ups 5", ["push_up", "push-ups", 5])))).toEqual({ squat: "10, 10, 7", push_up: "5" });
});

it("a move whose number is missing stays through a correction of another one", () => {
  const { rows } = cardRows(plan, {}, [entry("squat", []), entry("glute_bridge", [12]), entry("curl", [9, null])]);
  const log = openLog(ID, rows, null, {});
  expect(log.entries).toEqual([
    { exerciseId: "squat", sets: [{}] }, { exerciseId: "curl", sets: [{ reps: 9, weightKg: 5 }, { weightKg: 5 }] }, { exerciseId: "glute_bridge", sets: [{ reps: 12 }] },
  ]);
  const next = cardRows(plan, {}, serverSays(log, "the bridges were 14", ["glute_bridge", "bridges", 14]));
  expect(say(next)).toMatchObject({ squat: "?", glute_bridge: "14", curl: "9 × 5 kg, ?" });
  expect(hasMissing(next.rows)).toBe(true);
  expect(say(cardRows(plan, {}, serverSays(openLog(ID, next.rows, null, {}), "squats 12", ["squat", "squats", 12])))).toMatchObject({ squat: "12" });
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
