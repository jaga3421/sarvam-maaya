import type { MoveView } from "@/contracts/calls";
import type { FaultCode, Id, Instant, SetResult } from "@/domain/types";

export interface Asked { reps: number; shallow: number; sagging: number }

/** Spread evenly over the set, so that they are not all at its start. */
const isFaulty = (index: number, faulty: number, reps: number): boolean =>
  Math.floor(((index + 1) * faulty) / reps) > Math.floor((index * faulty) / reps);

/** What the camera would send for these push-ups. The server counts the faults itself. */
export function simulatedSet(
  { reps, shallow, sagging }: Asked, { id, workoutId, move, now }: { id: Id; workoutId: Id; move: MoveView; now: Instant },
): SetResult {
  return {
    id, workoutId, exerciseId: move.exerciseId, ...(move.variant && { variant: move.variant }), source: "simulated",
    startedAt: new Date(Date.parse(now) - reps * 3_000).toISOString(), endedAt: now, reps, faultyReps: {},
    perRep: Array.from({ length: reps }, (_, index) => {
      const faults: FaultCode[] = [];
      if (isFaulty(index, shallow, reps)) faults.push("pushup.shallow");
      if (isFaulty(index, sagging, reps)) faults.push("pushup.hips_sag");
      return { index, angles: { elbow: faults.includes("pushup.shallow") ? 118 : 92 }, faults };
    }),
  };
}
