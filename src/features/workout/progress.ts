import type { MoveView, WorkoutView } from "@/contracts/calls";
import type { Id, LoggedSet, PushUpVariant } from "@/domain/types";

/** A set that was done. One that a camera or the test page has already saved has an ID. */
export type DoneSet = LoggedSet & { id?: Id; variant?: PushUpVariant };
/** The sets of each move, by exercise. */
export type DoneSets = Record<string, DoneSet[]>;

/** How far the person has come. Only numbers, so that it can be kept in the browser. */
export interface Progress {
  done: DoneSets;
  skipped: string[];
  /** The rest between two sets ends then, in milliseconds. */
  restUntil: number | null;
  /** The first side was held this long, and the other one is next. */
  firstSide: number | null;
}

export type ProgressEvent =
  | { type: "set"; move: MoveView; set: DoneSet; now: number; restSeconds: number }
  | { type: "side"; seconds: number }
  | { type: "rested" }
  | { type: "skip" | "unskip"; exerciseId: string }
  /** Takes back the last set of this move, or the first side that was held after it. */
  | { type: "undo"; exerciseId: string }
  /** The server's view of the workout, which can hold sets this page does not know. */
  | { type: "synced"; workout: Pick<WorkoutView, "sets"> }
  | { type: "restart" };

export const START: Progress = { done: {}, skipped: [], restUntil: null, firstSide: null };

export const setsOf = ({ done }: Progress, exerciseId: string): DoneSet[] => done[exerciseId] ?? [];

const isOpen = (progress: Progress, { exerciseId, sets }: MoveView): boolean =>
  !progress.skipped.includes(exerciseId) && setsOf(progress, exerciseId).length < sets;

/** The place of the move that is on now, or -1 when all are done or skipped. Moves can leave the list at any time. */
export const currentMove = (items: readonly MoveView[], progress: Progress): number => items.findIndex((item) => isOpen(progress, item));

/** The set that a wrong tap can have added last. One that a camera or the test page has saved stays. */
export const canUndo = (progress: Progress, exerciseId: string): boolean => {
  const last = setsOf(progress, exerciseId).at(-1);
  return last !== undefined && last.id === undefined;
};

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
        ...progress, done: { ...progress.done, [move.exerciseId]: sets }, firstSide: null,
        // Only between the sets of one move. Reading about the next one is rest enough.
        restUntil: sets.length < move.sets ? now + restSeconds * 1000 : null,
      };
    }
    case "side":
      return { ...progress, firstSide: event.seconds };
    case "rested":
      return { ...progress, restUntil: null };
    case "skip":
      return { ...progress, skipped: [...new Set([...progress.skipped, event.exerciseId])], restUntil: null, firstSide: null };
    case "unskip":
      return { ...progress, skipped: progress.skipped.filter((id) => id !== event.exerciseId) };
    case "undo": {
      const { exerciseId } = event;
      if (progress.firstSide !== null) return { ...progress, firstSide: null };
      if (!canUndo(progress, exerciseId)) return progress;
      return { ...progress, done: { ...progress.done, [exerciseId]: setsOf(progress, exerciseId).slice(0, -1) }, restUntil: null };
    }
    case "synced": {
      const checked = event.workout.sets.filter((set) => (set.source === "camera" || set.source === "simulated")
        && !setsOf(progress, set.exerciseId).some(({ id }) => id === set.id));
      if (checked.length === 0) return progress;
      const done = { ...progress.done };
      for (const { id, exerciseId, reps, holdSeconds } of checked) {
        done[exerciseId] = [...(done[exerciseId] ?? []), { id, ...(reps !== undefined && { reps }), ...(holdSeconds !== undefined && { holdSeconds }) }];
      }
      return { ...progress, done };
    }
    case "restart":
      return START;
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
