import type { MoveView, WorkoutView } from "@/contracts/calls";
import type { Id, LoggedSet, PushUpVariant } from "@/domain/types";

/**
 * A set that was done. One that a camera or the test page has saved has an `id` and cannot be changed. A typed one has
 * a `key`, which is its ID on the server, and the time `at` which it was done, in milliseconds.
 */
export type DoneSet = LoggedSet & { id?: Id; key?: Id; at?: number; variant?: PushUpVariant };
/** The sets of each move, by exercise. */
export type DoneSets = Record<string, DoneSet[]>;

/** How far the person has come. Only numbers, so that it can be kept in the browser. */
export interface Progress {
  done: DoneSets;
  /** The moves of the sets that were done here, one for each set, the newest last. */
  order: string[];
  /** The keys of typed sets that were taken back, so that the server drops them too. */
  undone: Id[];
  skipped: string[];
  /** The rest between two sets ends then, in milliseconds. */
  restUntil: number | null;
  /** The weights that were chosen here, in kg. 0 is none. */
  weights?: Record<string, number>;
  /** The first side was held this long, and the other one is next. */
  firstSide: number | null;
}

/** The weight for the next set: what the person chose, else what they took last in this workout, else the one of the plan. */
export const weightOf = (progress: Progress, { exerciseId, weightKg }: MoveView): number | null =>
  (progress.weights?.[exerciseId] ?? setsOf(progress, exerciseId).findLast((set) => set.weightKg !== undefined)?.weightKg ?? weightKg) || null;

export type ProgressEvent =
  | { type: "set"; move: MoveView; set: DoneSet; now: number; restSeconds: number }
  | { type: "side"; seconds: number }
  | { type: "rested" }
  /** Rests until then, also when the last rest is over already. */
  | { type: "rest"; until: number }
  | { type: "skip" | "unskip"; exerciseId: string }
  | { type: "weight"; exerciseId: string; weightKg: number }
  /** Takes back the set that was done last, or the first side that was held after it. */
  | { type: "undo" }
  /** The server's view of the workout, which can hold sets this page does not know. */
  | { type: "synced"; workout: Pick<WorkoutView, "sets"> }
  | { type: "restart" };

export const START: Progress = { done: {}, order: [], undone: [], skipped: [], restUntil: null, firstSide: null };

export const setsOf = ({ done }: Progress, exerciseId: string): DoneSet[] => done[exerciseId] ?? [];

const isOpen = (progress: Progress, { exerciseId, sets }: MoveView): boolean =>
  !progress.skipped.includes(exerciseId) && setsOf(progress, exerciseId).length < sets;

/** The place of the move that is on now, or -1 when all are done or skipped. Moves can leave the list at any time. */
export const currentMove = (items: readonly MoveView[], progress: Progress): number => items.findIndex((item) => isOpen(progress, item));

/**
 * The set that was done last, whatever the order of the moves, with its number in that move. Null when its move was
 * skipped or taken out since. A set that a camera or the test page has saved is never meant.
 */
export function lastSet(items: readonly MoveView[], progress: Progress): { move: MoveView; number: number } | null {
  const exerciseId = progress.order.at(-1);
  const move = items.find((item) => item.exerciseId === exerciseId);
  if (!move || progress.skipped.includes(move.exerciseId)) return null;
  const number = setsOf(progress, move.exerciseId).findLastIndex(({ id }) => id === undefined) + 1;
  return number > 0 ? { move, number } : null;
}

/** The answer to "How many left?", in a sentence that can be spoken. `seconds` are those of a hold that is on. */
export function leftText(items: readonly MoveView[], progress: Progress, now: number, seconds?: number): string {
  const index = currentMove(items, progress);
  const move = items[index];
  if (!move) return "Nothing left.";
  const some = (count: number, what: string) => `${count} ${what}${count === 1 ? "" : "s"}`;
  if (seconds !== undefined) return `${some(seconds, "second")} left.`;
  const set = `set ${setsOf(progress, move.exerciseId).length + 1} of ${move.sets}`;
  if (progress.restUntil !== null) return `${some(Math.max(0, Math.ceil((progress.restUntil - now) / 1000)), "second")} of rest left. Then ${set}.`;
  const after = items.slice(index + 1).filter((item) => isOpen(progress, item)).length;
  return `This is ${set}. ${after === 0 ? "It is the last move." : `Then ${some(after, "more move")}.`}`;
}

/** The move that was skipped last and can still be done. */
export const lastSkipped = (items: readonly MoveView[], progress: Progress): MoveView | undefined =>
  progress.skipped.flatMap((id) => items.filter((item) => item.exerciseId === id && setsOf(progress, id).length < item.sets)).at(-1);

export const hasBegun = (progress: Progress): boolean =>
  progress.skipped.length > 0 || progress.firstSide !== null || Object.values(progress.done).some((sets) => sets.length > 0);

export function advance(progress: Progress, event: ProgressEvent): Progress {
  switch (event.type) {
    case "set": {
      const { move, now, restSeconds } = event;
      // The move can leave the list after a pain report, but the log still needs to know which one it was.
      const set = { ...event.set, ...(move.variant && { variant: move.variant }) };
      const sets = [...setsOf(progress, move.exerciseId), set];
      return {
        ...progress, done: { ...progress.done, [move.exerciseId]: sets }, order: [...progress.order, move.exerciseId], firstSide: null,
        // Only between the sets of one move. Reading about the next one is rest enough.
        restUntil: sets.length < move.sets ? now + restSeconds * 1000 : null,
      };
    }
    case "side":
      return { ...progress, firstSide: event.seconds };
    case "weight":
      return { ...progress, weights: { ...progress.weights, [event.exerciseId]: event.weightKg } };
    case "rested":
      return { ...progress, restUntil: null };
    case "rest":
      return { ...progress, restUntil: event.until };
    case "skip":
      return { ...progress, skipped: [...new Set([...progress.skipped, event.exerciseId])], restUntil: null, firstSide: null };
    case "unskip":
      return { ...progress, skipped: progress.skipped.filter((id) => id !== event.exerciseId) };
    case "undo": {
      if (progress.firstSide !== null) return { ...progress, firstSide: null };
      const exerciseId = progress.order.at(-1);
      if (exerciseId === undefined) return progress;
      const sets = setsOf(progress, exerciseId);
      const last = sets.findLastIndex(({ id }) => id === undefined);
      const key = sets[last]?.key;
      return {
        ...progress, ...(key && { undone: [...progress.undone, key] }), done: { ...progress.done, [exerciseId]: sets.filter((_, i) => i !== last) }, order: progress.order.slice(0, -1), restUntil: null,
      };
    }
    case "synced": {
      const isKnown = (set: WorkoutView["sets"][number]) =>
        progress.undone.includes(set.id) || setsOf(progress, set.exerciseId).some(({ id, key }) => id === set.id || key === set.id);
      const others = event.workout.sets.filter((set) => !isKnown(set));
      if (others.length === 0) return progress;
      const done = { ...progress.done };
      for (const { id, exerciseId, source, reps, holdSeconds, weightKg } of others) {
        const isChecked = source === "camera" || source === "simulated";
        const set: DoneSet = {
          ...(isChecked ? { id } : { key: id }), ...(reps !== undefined && { reps }), ...(holdSeconds !== undefined && { holdSeconds }),
          ...(weightKg !== undefined && { weightKg }),
        };
        // A typed one from another page goes first, because "Take back" means the last one that was done here.
        done[exerciseId] = isChecked ? [...(done[exerciseId] ?? []), set] : [set, ...(done[exerciseId] ?? [])];
      }
      return { ...progress, done };
    }
    case "restart":
      return { ...START, undone: progress.undone };
  }
}

export const COUNTDOWN_SECONDS = 3;

/** Where a hold is, from the clock, so that a slow or sleeping page does not make it longer. */
export function holdAt(startedAt: number, now: number, seconds: number): { phase: "ready" | "hold" | "over"; left: number; held: number } {
  const passed = (now - startedAt) / 1000 - COUNTDOWN_SECONDS;
  if (passed < 0) return { phase: "ready", left: Math.ceil(-passed), held: 0 };
  if (passed >= seconds) return { phase: "over", left: 0, held: seconds };
  return { phase: "hold", left: Math.ceil(seconds - passed), held: Math.floor(passed) };
}
