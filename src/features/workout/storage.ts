import type { Id, PushUpVariant } from "@/domain/types";
import { type DoneSet, type Progress, START } from "./progress";

// In localStorage, because an iPhone may close an installed app while it lies on the floor. It holds numbers and IDs
// only: never a note, a name or anything about pain.

const PREFIX = "maaya.workout.";
const VARIANTS: readonly unknown[] = ["wall", "knee", "full"] satisfies PushUpVariant[];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const orNull = (value: unknown): number | null => (typeof value === "number" ? value : null);

/** Only what belongs there, so that nothing else can get in or out. */
function cleanSet(set: Record<string, unknown>): DoneSet {
  const { id, variant, reps, holdSeconds, weightKg } = set;
  return {
    ...(typeof id === "string" && { id }), ...(VARIANTS.includes(variant) && { variant: variant as PushUpVariant }),
    ...(typeof reps === "number" && { reps }), ...(typeof holdSeconds === "number" && { holdSeconds }),
    ...(typeof weightKg === "number" && { weightKg }),
  };
}

const keys = (): string[] => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? "").filter((key) => key.startsWith(PREFIX));

/** Storage can be off or full. Then the progress lives as long as the page. */
function attempt<T>(work: () => T, otherwise: T): T {
  try {
    return work();
  } catch {
    return otherwise;
  }
}

/** The progress in this workout before a reload. Anything that is damaged counts as not there. */
export const readProgress = (workoutId: Id): Progress => attempt(() => {
  const saved: unknown = JSON.parse(localStorage.getItem(PREFIX + workoutId) ?? "null");
  if (!isRecord(saved) || !isRecord(saved.done) || !Array.isArray(saved.skipped)) return START;
  const done = Object.entries(saved.done);
  if (!done.every((entry): entry is [string, Record<string, unknown>[]] => Array.isArray(entry[1]) && entry[1].every(isRecord))) return START;
  return {
    done: Object.fromEntries(done.map(([exerciseId, sets]) => [exerciseId, sets.map(cleanSet)])),
    skipped: saved.skipped.filter((id) => typeof id === "string"),
    restUntil: orNull(saved.restUntil), firstSide: orNull(saved.firstSide),
  };
}, START);

/** Keeps this one and drops all others: they belong to another day, or to somebody else on this device. */
export const writeProgress = (workoutId: Id, progress: Progress): void => attempt(() => {
  keys().filter((key) => key !== PREFIX + workoutId).forEach((key) => localStorage.removeItem(key));
  localStorage.setItem(PREFIX + workoutId, JSON.stringify(progress));
}, undefined);

/** For a workout that is closed, and without an ID for a person who leaves. */
export const clearProgress = (workoutId?: Id): void => attempt(() => {
  (workoutId ? [PREFIX + workoutId] : keys()).forEach((key) => localStorage.removeItem(key));
}, undefined);
