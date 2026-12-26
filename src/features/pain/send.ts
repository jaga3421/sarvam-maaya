import type { PainRequest } from "@/contracts/workouts";
import { api } from "../api";
import { post } from "../outbox";
import { keepStopped, sendStop, settleStopped } from "../stopped";
import type { Id } from "@/domain/types";

const SOON_MS = 3_000;

/** Waits for `work`, but not for long, because advice must not wait for a slow server. The work goes on. */
export const soon = (work: Promise<unknown>): Promise<unknown> =>
  Promise.race([work, new Promise((resolve) => setTimeout(resolve, SOON_MS))]);

/**
 * Saves the report, before anything else that still waits, and keeps trying. Resolves after the first try, whatever
 * came of it, because the person must get the advice either way. An urgent one stops `workoutId`, also when this page
 * closes before the report is through: the next page then sends the stop alone.
 */
export function sendPain(owner: string, report: PainRequest, workoutId: Id, onSaved?: () => void): Promise<void> {
  if (report.urgent) keepStopped(owner, workoutId);
  return post({
    owner,
    send: () => api.reportPain(report, owner),
    onDone() {
      if (report.urgent) settleStopped(workoutId);
      onSaved?.();
    },
    onLost() {
      if (report.urgent) sendStop(owner, workoutId);
    },
  }, { isFirst: true });
}
