import type { Id, SetResult } from "@/domain/types";
import { api, ApiError } from "../api";
import type { DoneSet, Progress } from "./progress";

function resultOf(workoutId: Id, exerciseId: string, { key, at, variant, reps, holdSeconds, weightKg }: DoneSet & { key: Id; at: number }): SetResult {
  return {
    id: key, workoutId, exerciseId, ...(variant && { variant }), source: "typed",
    startedAt: new Date(at - Math.max(1, holdSeconds ?? 0) * 1000).toISOString(), endedAt: new Date(at).toISOString(),
    ...(reps !== undefined && { reps }), ...(holdSeconds !== undefined && { holdSeconds }), ...(weightKg !== undefined && { weightKg }),
    perRep: [], faultyReps: {},
  };
}

type Step = { key: Id; run: () => Promise<unknown>; isRemoval: boolean };

function nextStep(owner: string, workoutId: Id, { done, undone }: Progress, known: Set<Id>, refused: Set<Id>): Step | undefined {
  const back = undone.find((key) => known.has(key) && !refused.has(key));
  if (back) return { key: back, run: () => api.removeSet(workoutId, back, owner), isRemoval: true };
  for (const [exerciseId, sets] of Object.entries(done)) {
    for (const set of sets) {
      const { key, at } = set;
      if (!key || at === undefined || known.has(key) || refused.has(key)) continue;
      return { key, run: () => api.sendSet(workoutId, resultOf(workoutId, exerciseId, { ...set, key, at }), owner), isRemoval: false };
    }
  }
}

/**
 * Brings the typed sets of the server in line with this page, one after the other. `known` are the ones it has, and is
 * kept up to date here. Stops without a connection: the next look at the server begins again. The same set twice counts
 * once there. Tells whether a set was removed.
 */
export async function sendSets(owner: string, workoutId: Id, known: Set<Id>, refused: Set<Id>, progress: () => Progress): Promise<boolean> {
  let hasRemoved = false;
  for (let step; (step = nextStep(owner, workoutId, progress(), known, refused)); ) {
    try {
      await step.run();
      if (step.isRemoval) {
        known.delete(step.key);
        hasRemoved = true;
      } else known.add(step.key);
    } catch (error) {
      if (!(error instanceof ApiError) || error.retryable) return hasRemoved;
      refused.add(step.key);   // it stays on the device, for the log
    }
  }
  return hasRemoved;
}
