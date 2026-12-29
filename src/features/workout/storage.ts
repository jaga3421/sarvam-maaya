import type { Id, PushUpVariant } from "@/domain/types";
import { LEFTOVERS } from "../person";
import { type DoneSet, type Progress, START } from "./progress";

// In localStorage, because an iPhone may close an installed app while it lies on the floor. It holds numbers and IDs
// only: never a note, a name or anything about pain.

const PREFIX = "maaya.workout.";
const VARIANTS: readonly unknown[] = ["wall", "knee", "full"] satisfies PushUpVariant[];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const orNull = (value: unknown): number | null => (typeof value === "number" ? value : null);

/** Only what belongs there, so that nothing else can get in or out. */
function cleanSet(set: Record<string, unknown>): DoneSet {
  const { id, key, at, variant, reps, holdSeconds, weightKg } = set;
  return {
    ...(typeof id === "string" && { id }), ...(typeof key === "string" && { key }), ...(typeof at === "number" && { at }), ...(VARIANTS.includes(variant) && { variant: variant as PushUpVariant }),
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

/** What the person before left here goes before anything is read or written for the new one, and only then. */
export const dropLeftovers = (): void => attempt(() => {
  if (localStorage.getItem(LEFTOVERS) === null) return;
  keys().forEach((key) => localStorage.removeItem(key));
  localStorage.removeItem(LEFTOVERS);
}, undefined);

/** The progress in this workout before a reload. Anything that is damaged counts as not there. */
export const readProgress = (workoutId: Id): Progress => attempt(() => {
  dropLeftovers();
  const saved: unknown = JSON.parse(localStorage.getItem(PREFIX + workoutId) ?? "null");
  if (!isRecord(saved) || !isRecord(saved.done) || !Array.isArray(saved.skipped)) return START;
  const done = Object.entries(saved.done);
  if (!done.every((entry): entry is [string, Record<string, unknown>[]] => Array.isArray(entry[1]) && entry[1].every(isRecord))) return START;
  const sets = Object.fromEntries(done.map(([exerciseId, all]) => [exerciseId, all.map(cleanSet)]));
  // Without a full order, such as from an older version of this page, the moves count one after the other.
  const plain = Object.entries(sets).flatMap(([exerciseId, all]) => all.filter(({ id }) => id === undefined).map(() => exerciseId));
  const order = Array.isArray(saved.order) ? saved.order.filter((id) => typeof id === "string") : [];
  const weights = isRecord(saved.weights) ? Object.fromEntries(Object.entries(saved.weights).filter((one): one is [string, number] => typeof one[1] === "number")) : {};
  return {
    ...(Object.keys(weights).length > 0 && { weights }), done: sets, order: order.toSorted().join() === plain.toSorted().join() ? order : plain,
    undone: Array.isArray(saved.undone) ? saved.undone.filter((id) => typeof id === "string") : [],
    skipped: saved.skipped.filter((id) => typeof id === "string"),
    restUntil: orNull(saved.restUntil), firstSide: orNull(saved.firstSide),
  };
}, START);

/** Until the end of the next day a workout can still be confirmed. */
const KEPT_MS = 48 * 60 * 60 * 1000;
const isOld = (key: string): boolean => attempt(() => {
  const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
  return !isRecord(saved) || typeof saved.savedAt !== "number" || Date.now() - saved.savedAt > KEPT_MS;
}, true);

/** Drops the ones that are too old to confirm. The others stay, because home still asks about them. */
export const writeProgress = (workoutId: Id, progress: Progress): void => attempt(() => {
  dropLeftovers();
  keys().filter((key) => key !== PREFIX + workoutId && isOld(key)).forEach((key) => localStorage.removeItem(key));
  localStorage.setItem(PREFIX + workoutId, JSON.stringify({ ...progress, savedAt: Date.now() }));
}, undefined);

export const hasKeptSets = (workoutId: Id): boolean => Object.values(readProgress(workoutId).done).some((sets) => sets.length > 0);

/** For a workout that is logged or given up, and without an ID for a person who leaves. */
export const clearProgress = (workoutId?: Id): void => attempt(() => {
  (workoutId ? [PREFIX + workoutId] : [...keys(), LEFTOVERS]).forEach((key) => localStorage.removeItem(key));
}, undefined);
