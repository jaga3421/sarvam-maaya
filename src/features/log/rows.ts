import type { WorkoutView } from "@/contracts/calls";
import type { DraftEntry } from "@/contracts/logs";
import type { KeptLog, LogRequest } from "@/contracts/workouts";
import { EXERCISES } from "@/domain/library/exercises";
import { spokenName } from "@/domain/library/names";
import { capitalise } from "@/domain/text";
import type { Felt, PushUpVariant } from "@/domain/types";
import type { DoneSet, DoneSets } from "../workout/progress";

/** One set as it is typed. An empty amount saves nothing. */
export interface SetRow {
  amount: string;
  weight: string;
  /** Counted by a camera or the test page, so it cannot be changed here. */
  isCounted: boolean;
  /** Who filled it: the plan, the workout before this page, the keyboard, or a voice note. */
  from: "plan" | "done" | "typed" | "heard";
  /** Heard, but not surely right. */
  isUnsure?: boolean;
  /** What a voice note said about a set that has another number already. The person chooses. */
  said?: { amount: string; weight: string };
}
export interface MoveRow {
  exerciseId: string;
  variant?: PushUpVariant;
  name: string;
  isHold: boolean;
  eachSide: boolean;
  hasWeight: boolean;
  /** Reps or seconds of each planned set. Null for a move that is no longer in the plan. */
  planned: number | null;
  sets: SetRow[];
}

export const FEELINGS: { value: Felt; label: string }[] = [
  { value: "easy", label: "Easy" }, { value: "right", label: "Just right" }, { value: "hard", label: "Hard" },
];
export const MOST_SETS = 10;
const MOST = { reps: 200, seconds: 1800, kg: 200 };

const text = (value: number | undefined): string => (value === undefined ? "" : String(value));

/** The rows of a log: what was done, then empty ones up to the plan. A move that was taken out keeps what was done. */
export function rowsOf(workout: Pick<WorkoutView, "items" | "type">, done: DoneSets): MoveRow[] {
  const typed = (sets: DoneSet[], isHold: boolean): SetRow[] =>
    sets.map((set): SetRow => ({ amount: text(isHold ? set.holdSeconds : set.reps), weight: text(set.weightKg), isCounted: set.id !== undefined, from: "done" }));

  const planned = workout.items.map(({ exerciseId, variant, name, holdSeconds, reps, eachSide, weightKg, hasWeight, sets }): MoveRow => {
    const isHold = holdSeconds !== undefined;
    const known = typed(done[exerciseId] ?? [], isHold);
    const blank = Array.from({ length: Math.max(0, sets - known.length) }, (): SetRow => ({ amount: "", weight: known.at(-1)?.weight || text(weightKg), isCounted: false, from: "plan" }));
    return {
      exerciseId, ...(variant && { variant }), name, isHold, eachSide, hasWeight: weightKg !== undefined || hasWeight === true,
      planned: holdSeconds ?? reps ?? null, sets: [...known, ...blank].slice(0, MOST_SETS),
    };
  });
  const gone = Object.entries(done).flatMap(([exerciseId, sets]): MoveRow[] => {
    const move = EXERCISES.find(({ id }) => id === exerciseId);
    if (!move || sets.length === 0 || workout.items.some((item) => item.exerciseId === exerciseId)) return [];
    const variant = sets.find((set) => set.variant)?.variant;
    const isHold = move.measure === "hold";
    return [{
      exerciseId, ...(variant && { variant }), name: capitalise(spokenName(exerciseId, variant)), isHold, eachSide: move.eachSide,
      hasWeight: move.type === "resistance" || sets.some((set) => set.weightKg !== undefined), planned: null, sets: typed(sets, isHold).slice(0, MOST_SETS),
    }];
  });
  return [...planned, ...gone];
}

/** An empty row for a move that is not in the plan. */
export const rowOf = (exerciseId: string): MoveRow | null => {
  const move = EXERCISES.find(({ id }) => id === exerciseId);
  return move ? {
    exerciseId, name: move.name, isHold: move.measure === "hold", eachSide: move.eachSide, hasWeight: move.type === "resistance", planned: null, sets: [],
  } : null;
};

/**
 * Puts what was heard into the rows. It fills what is empty and what only came from the plan. A number that somebody
 * typed, did or said before stays, and the other one is kept beside it as a question.
 */
export function hearSets(rows: readonly MoveRow[], { exerciseId, sets, check }: DraftEntry): MoveRow[] {
  const known = rows.find((row) => row.exerciseId === exerciseId);
  const row = known ?? (exerciseId ? rowOf(exerciseId) : null);
  if (!row || sets.length === 0) return [...rows];
  // "Squats were ok, used 10 kg" is about the sets that are there. It is no set of its own.
  const [weight, other] = new Set(sets.map(({ weightKg }) => weightKg));
  if (weight != null && other === undefined && row.sets.length > 0 && sets.every(({ reps, holdSeconds }) => reps === null && holdSeconds === null)) {
    const weighed = row.sets.map((set): SetRow => {
      const known = set.weight.trim();
      if (set.isCounted || Number(known.replace(",", ".")) === weight) return set;
      return known === "" || set.from === "plan" ? { ...set, weight: String(weight), ...(set.amount.trim() && { from: "heard" as const, isUnsure: true }) } : { ...set, said: { amount: set.amount, weight: String(weight) } };
    });
    return rows.map((one) => (one === known ? { ...row, sets: weighed, hasWeight: true } : one));
  }
  const next = [...row.sets];
  sets.slice(0, MOST_SETS).forEach((set, i) => {
    const old = next[i] ?? { amount: "", weight: next.at(-1)?.weight ?? "", isCounted: false, from: "plan" as const };
    const amount = text((row.isHold ? set.holdSeconds : set.reps) ?? undefined);
    const weight = set.weightKg === null ? old.weight : String(set.weightKg);
    const isUnsure = check || set.check || amount === "";
    const isFree = !old.isCounted && (old.from === "plan" || (old.amount.trim() === "" && (old.weight.trim() === "" || old.weight === weight)));
    const isSameAmount = amount !== "" && old.amount === amount;
    // The same set again, now with its weight.
    if (!old.isCounted && isSameAmount && old.weight.trim() === "" && weight !== "") next[i] = { ...old, weight, from: "heard", isUnsure: true };
    else if (isFree) next[i] = { amount: amount || old.amount, weight, isCounted: false, from: "heard", isUnsure };
    else {
      const isSame = (amount === "" || Number(old.amount.replace(",", ".")) === Number(amount)) && old.weight === weight;
      // Heard twice, and clear once, is clear.
      next[i] = isSame ? { ...old, said: undefined, ...(old.isUnsure && { isUnsure }) } : { ...old, said: { amount: amount || old.amount, weight } };
    }
  });
  const filled = { ...row, sets: next, hasWeight: row.hasWeight || sets.some(({ weightKg }) => weightKg !== null) };
  return known ? rows.map((one) => (one === known ? filled : one)) : [...rows, filled];
}

type Part = "amount" | "weight";
export interface Wrong { move: number; set: number; part: Part; message: string }

/** null for an empty box, undefined for something that is no allowed number. */
function read(typed: string, most: number, isWhole: boolean): number | null | undefined {
  if (typed.trim() === "") return null;
  const number = Number(typed.replace(",", "."));
  return Number.isFinite(number) && number >= 0 && number <= most && (!isWhole || Number.isInteger(number)) ? number : undefined;
}

/** What to send, and every box that has to change first. A set of 0 did not happen, so it is left out like an empty one. */
export function readRows(rows: readonly MoveRow[]): { entries: LogRequest["entries"]; wrong: Wrong[] } {
  const wrong: Wrong[] = [];
  const entries = rows.flatMap((row, move) => {
    const sets = row.sets.flatMap((one, set) => {
      const amount = read(one.amount, row.isHold ? MOST.seconds : MOST.reps, !row.isHold);
      const weight = row.hasWeight ? read(one.weight, MOST.kg, false) : null;
      if (amount === undefined) {
        const message = row.isHold ? `Enter 0 to ${MOST.seconds} seconds, or leave it empty.` : `Enter a whole number from 0 to ${MOST.reps}, or leave it empty.`;
        wrong.push({ move, set, part: "amount", message });
      }
      // The weight of a set that did not happen does not matter.
      if (amount && weight === undefined) wrong.push({ move, set, part: "weight", message: `Enter 0 to ${MOST.kg} kg, or leave it empty.` });
      if (!amount) return [];
      return [{ ...(row.isHold ? { holdSeconds: amount } : { reps: amount }), ...(typeof weight === "number" && { weightKg: weight }) }];
    });
    return sets.length > 0 ? [{ exerciseId: row.exerciseId, ...(row.variant && { variant: row.variant }), sets }] : [];
  });
  return { entries, wrong };
}

/** Whether two logs say the same. The database can change the order of the fields, so only what counts is compared. */
export const isSameLog = (one: KeptLog, other: KeptLog): boolean => {
  const said = ({ entries, felt, note }: KeptLog) => JSON.stringify([
    entries.map(({ exerciseId, sets }) => [exerciseId, sets.map(({ reps, holdSeconds, weightKg }) => [reps, holdSeconds, weightKg || 0])]),
    felt ?? null, note ?? "",
  ]);
  return said(one) === said(other);
};

/** "10, 8" or "15 s, 15 s". */
export const saySets = (sets: LogRequest["entries"][number]["sets"]): string =>
  sets.map(({ reps, holdSeconds, weightKg }) => `${holdSeconds === undefined ? reps : `${holdSeconds} s`}${weightKg ? ` × ${weightKg} kg` : ""}`).join(", ");
