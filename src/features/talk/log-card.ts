import type { WorkoutView } from "@/contracts/calls";
import type { DraftEntry } from "@/contracts/logs";
import type { OpenLog } from "@/contracts/talk";
import { MOST_MOVES } from "@/contracts/workouts";
import type { Felt, Id } from "@/domain/types";
import { hearSets, type MoveRow, readRows, rowsOf, type SetRow } from "../log/rows";
import type { DoneSets } from "../workout/progress";

// The rows of the card "Your sets". No request and no page in here.

export const CLOSED = "Your plan has changed. This workout is closed already.";

/** A move that came back without sets: they were taken out by hand before. Without words it was not said now. */
const isTakenOut = ({ said, sets }: DraftEntry): boolean => said === "" && sets.length === 0;

/**
 * What the guided workout has counted, with the moves of the card in place of its own. What a camera has counted stays,
 * and another number for it is a question in the row.
 */
export function cardRows(workout: Pick<WorkoutView, "items" | "type">, done: DoneSets, entries: readonly DraftEntry[]): { rows: MoveRow[]; unknown: DraftEntry[] } {
  const said = entries.filter(({ exerciseId }) => exerciseId !== null);
  const isSaid = (id: string) => said.some(({ exerciseId }) => exerciseId === id);
  const counted = rowsOf(workout, Object.fromEntries(Object.entries(done).map(([id, sets]) => [id, sets.filter((set) => set.id !== undefined)])));
  const start = rowsOf(workout, done).map((row) =>
    (isSaid(row.exerciseId) ? { ...row, sets: counted.find(({ exerciseId }) => exerciseId === row.exerciseId)?.sets ?? [] } : row));
  const unclear = { reps: null, holdSeconds: null, weightKg: null, check: true };
  return {
    // A move that was named without a number still has a place where the number is missing.
    rows: said.filter((entry) => !isTakenOut(entry)).map((entry) => (entry.sets.length > 0 ? entry : { ...entry, sets: [unclear] })).reduce(hearSets, start),
    unknown: entries.filter(({ exerciseId }) => exerciseId === null),
  };
}

const isEmpty = ({ amount }: SetRow): boolean => amount.trim() === "";
/** It was said, but the number was not clear. */
const isMissing = (set: SetRow): boolean => set.from === "heard" && isEmpty(set);
export const hasMissing = (rows: readonly MoveRow[]): boolean => rows.some(({ sets }) => sets.some(isMissing));

/** "10, 8, ?" or "30 s", or null for a move that nobody did. */
export function sayRow({ sets, isHold, hasWeight }: MoveRow): { amounts: string; isUnsure: boolean } | null {
  const shown = sets.filter((set) => isMissing(set) || (!isEmpty(set) && Number(set.amount.replace(",", ".")) !== 0));
  if (shown.length === 0) return null;
  const say = (set: SetRow) => (isMissing(set) ? "?" : `${set.amount.trim()}${isHold ? " s" : ""}${hasWeight && Number(set.weight.replace(",", ".")) ? ` × ${set.weight.trim()} kg` : ""}`);
  return { amounts: shown.map(say).join(", "), isUnsure: shown.some(({ isUnsure, said }) => isUnsure || said !== undefined) };
}

/** A set as it goes with the next words. Without its number it still has its place, and maybe its weight. */
function setsIn(row: MoveRow, set: SetRow): OpenLog["entries"][number]["sets"] {
  const read = (one: SetRow) => readRows([{ ...row, sets: [one] }]).entries[0]?.sets ?? [];
  if (!isMissing(set)) return read(set);
  const [weighed] = read({ ...set, amount: "1" });
  return [weighed?.weightKg ? { weightKg: weighed.weightKg } : {}];
}

/** What goes with the next words. A move without sets is in it too, or the ones of the guided workout would come back. */
export function openLog(workoutId: Id, rows: readonly MoveRow[], felt: Felt | null, done: DoneSets): OpenLog {
  const known = rows.map((row) => ({ exerciseId: row.exerciseId, sets: row.sets.flatMap((set) => setsIn(row, set)) })).filter(({ sets }) => sets.length > 0);
  const out = Object.keys(done).filter((id) => done[id]!.length > 0 && !known.some(({ exerciseId }) => exerciseId === id));
  return { workoutId, felt, entries: [...known, ...out.map((exerciseId) => ({ exerciseId, sets: [] }))].slice(0, MOST_MOVES) };
}
