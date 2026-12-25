import type { Id } from "@/domain/types";
import { type Progress, START } from "./progress";

const keyOf = (workoutId: Id) => `maaya.workout.${workoutId}`;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const orNull = (value: unknown): number | null => (typeof value === "number" ? value : null);

/** The progress in this workout before a reload. Anything that is damaged counts as not there. */
export function readProgress(workoutId: Id): Progress {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(keyOf(workoutId)) ?? "null");
    if (!isRecord(saved) || !isRecord(saved.done) || !Array.isArray(saved.skipped)) return START;
    if (!Object.values(saved.done).every((sets) => Array.isArray(sets) && sets.every(isRecord))) return START;
    return {
      done: saved.done as Progress["done"], skipped: saved.skipped.filter((id) => typeof id === "string"),
      restUntil: orNull(saved.restUntil), firstSide: orNull(saved.firstSide),
    };
  } catch {
    return START;
  }
}

export function writeProgress(workoutId: Id, progress: Progress): void {
  try {
    sessionStorage.setItem(keyOf(workoutId), JSON.stringify(progress));
  } catch {
    // Storage can be off or full. Then the progress lives as long as the page.
  }
}
