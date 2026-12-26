import type { PlanDraft, PlanMove } from "@/contracts/documents";
import type { PlanRequest } from "@/contracts/plan";
import { PLAN } from "@/domain/documents";
import { EXERCISES } from "@/domain/library/exercises";
import type { Exercise } from "@/domain/library/types";
import { blockedBy } from "@/domain/plan";
import type { Experience, Profile } from "@/domain/types";

export type Part = "sets" | "amount" | "weight";

/** One move of the page, as the person checks it. */
export interface Row {
  /** What the page says. It stays on this phone. */
  read: PlanMove;
  /** Null until the person says which move it is. */
  move: Exercise | null;
  sets: string; amount: string; weight: string;
  /** Not on the page, so it is our number. */
  suggested: Part[];
  /** Read, but not surely right. */
  isUnsure: boolean;
  /** The person leaves it out. */
  isOut: boolean;
}
export interface Day { label: string; rows: Row[] }

const text = (value: number | null): string => (value === null ? "" : String(value));

/** The numbers of the page for this move, with ours where it has none. */
function rowFor(read: PlanMove, move: Exercise | null, experience: Experience, isUnsure: boolean): Row {
  if (!move) return { read, move, sets: "", amount: "", weight: "", suggested: [], isUnsure, isOut: false };
  const [sets, amount] = move.base[experience];
  const onPage = move.measure === "hold" ? read.holdSeconds : read.reps;
  return {
    read, move, isUnsure, isOut: false,
    sets: text(read.sets ?? sets), amount: text(onPage ?? amount), weight: move.type === "resistance" ? text(read.weightKg) : "",
    suggested: [...(read.sets === null ? ["sets" as const] : []), ...(onPage === null ? ["amount" as const] : [])],
  };
}

export const daysOf = (draft: PlanDraft, { experience }: Profile): Day[] =>
  draft.days.map(({ label, moves }, i) => ({
    label: label || `Day ${i + 1}`,
    rows: moves.map((read) => rowFor(read, EXERCISES.find(({ id }) => id === read.exerciseId) ?? null, experience, read.check)),
  }));

/** The person said which move it is, so only its numbers can still be ours. */
export const withMove = (row: Row, id: string, { experience }: Profile): Row =>
  rowFor(row.read, EXERCISES.find((move) => move.id === id) ?? null, experience, false);

/** Typing answers the question about this move. */
export const withTyped = (row: Row, part: Part, value: string): Row =>
  ({ ...row, [part]: value, isUnsure: false, suggested: row.suggested.filter((one) => one !== part) });

export type State = { is: "in" | "asked" | "out" } | { is: "blocked"; why: string };

/** What happens with each move of a day. The reasons are the ones that the server goes by. */
export function statesOf({ rows }: Day, profile: Profile): State[] {
  const seen = new Set<string>();
  return rows.map(({ move, isOut }): State => {
    if (isOut) return { is: "out" };
    if (!move) return { is: "asked" };
    // A log goes by the move, so a day has it once.
    if (seen.has(move.id)) return { is: "blocked", why: "This day has it already" };
    seen.add(move.id);
    const why = blockedBy(move, profile);
    return why ? { is: "blocked", why } : { is: "in" };
  });
}

/** The moves that a person can choose for a row: what they may do now and the day does not have. The one it has stays in the list. */
export const choicesFor = ({ rows }: Day, row: Row, profile: Profile): Exercise[] =>
  EXERCISES.filter((move) => move === row.move || (!blockedBy(move, profile) && !rows.some((one) => !one.isOut && one.move === move)));

export interface Wrong { day: number; row: number; part: Part | "move"; message: string }

const read = (typed: string): number => (typed.trim() === "" ? Number.NaN : Number(typed.replace(",", ".")));
const isWhole = (value: number, [least, most]: readonly [number, number]) => Number.isInteger(value) && value >= least && value <= most;

/**
 * The plan to save, and every box that has to change first. A move that is not right for the person now goes along, because
 * it comes back when an injury has healed. A day with nothing else is left out.
 */
export function readDays(days: readonly Day[], profile: Profile): { plan: PlanRequest; wrong: Wrong[] } {
  const wrong: Wrong[] = [];
  const kept = days.map((day, d) => {
    const states = statesOf(day, profile);
    const seen = new Set<string>();
    const items = day.rows.flatMap(({ move, ...row }, r) => {
      const state = states[r]!.is;
      if (state === "asked") wrong.push({ day: d, row: r, part: "move", message: "Choose a move, or leave it out." });
      if (!move || state === "out" || seen.has(move.id)) return [];
      seen.add(move.id);
      const [sets, amount, weight] = [read(row.sets), read(row.amount), read(row.weight)];
      const isHold = move.measure === "hold";
      const limits = isHold ? PLAN.seconds : PLAN.reps;
      const [lightest, heaviest] = PLAN.weightKg;
      const hasWeight = move.type === "resistance" && row.weight.trim() !== "";
      const found: Wrong[] = [];
      const say = (part: Part, message: string) => found.push({ day: d, row: r, part, message });
      if (!isWhole(sets, PLAN.sets)) say("sets", `Enter ${PLAN.sets.join(" to ")} sets.`);
      if (!isWhole(amount, limits)) say("amount", `Enter ${limits.join(" to ")} ${isHold ? "seconds" : "reps"}.`);
      if (hasWeight && !(weight >= lightest && weight <= heaviest && Number(weight.toFixed(1)) === weight)) {
        say("weight", `Enter ${lightest} to ${heaviest} kg, such as 7.5, or leave it empty.`);
      }
      // Without boxes on the screen nobody could correct it, so it must never stop the rest.
      if (state === "blocked" && found.length > 0) return [];
      wrong.push(...found);
      return [{ exerciseId: move.id, sets, ...(isHold ? { holdSeconds: amount } : { reps: amount }), ...(hasWeight && { weightKg: weight }) }];
    });
    return states.some(({ is }) => is === "in") ? [{ items }] : [];
  });
  return { plan: { days: kept.flat() }, wrong };
}
