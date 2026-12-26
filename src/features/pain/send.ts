import { useSyncExternalStore } from "react";
import type { HomeView } from "@/contracts/calls";
import type { PainRequest } from "@/contracts/workouts";
import type { Id } from "@/domain/types";
import { apiFor } from "../api";
import { post } from "../outbox";
import { markDropped } from "../person";
import { keepStopped, sendStop, settleStopped } from "../stopped";
import { dropReport, keepReport, type KeptReport, keptReports } from "./kept";

const SOON_MS = 3_000;

/** Waits for `work`, but not for long, because advice must not wait for a slow server. The work goes on. */
export const soon = (work: Promise<unknown>): Promise<unknown> =>
  Promise.race([work, new Promise((resolve) => setTimeout(resolve, SOON_MS))]);

/** `waiting`: a try has failed or takes long, and it goes on. `lost`: it will not be saved. */
export type ReportState = "none" | "sending" | "waiting" | "saved" | "lost" | "signedOut";

/** The reports under way on this page, by the time of each. */
const underWay = new Map<string, "sending" | "waiting">();
let last: ReportState = "none";
const listeners = new Set<() => void>();
function tell(at: string, state: Exclude<ReportState, "none">): void {
  if (state === "sending" || state === "waiting") underWay.set(at, state);
  else {
    underWay.delete(at);
    last = state;
  }
  listeners.forEach((listener) => listener());
}

/** How it stands with what was reported on this page, or left behind by the one before. */
export const useReportState = (): ReportState => useSyncExternalStore((listener) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}, () => {
  const states = [...underWay.values()];
  return states.includes("waiting") ? "waiting" : states.length > 0 ? "sending" : last;
}, () => "none");

interface Ends {
  onDone: (home: HomeView | undefined) => void;
  /** Not called when the session has ended: then it stays here for the same person. Anybody else drops it unread. */
  onLost: () => void;
}

async function deliver(owner: string, report: PainRequest & { at: string }, { onDone, onLost }: Ends): Promise<void> {
  const { at } = report;
  let home: HomeView | undefined;
  tell(at, "sending");
  await post({
    owner,
    send: async () => void ({ home } = await apiFor(owner).reportPain(report)),
    onDone() {
      onDone(home);
      tell(at, "saved");
    },
    onLost(error) {
      if (error?.code === "NOT_SIGNED_IN") return tell(at, "signedOut");
      // The page of the next person can have dropped it first, and then it has said so already.
      if (error?.code === "OTHER_PERSON" && keptReports(owner).some((kept) => kept.at === at)) markDropped();
      onLost();
      tell(at, "lost");
    },
  }, { isAlone: true });
  if (underWay.has(at)) tell(at, "waiting");
}

/**
 * Saves the report beside everything else that is being sent, and keeps trying. Resolves after the first try, whatever
 * came of it, because the person must get the advice either way. When this page closes too early, the next one goes
 * on: with the report, or for an urgent one with the stop of `workoutId` and the rest, without saying why. Without a
 * workout there is nothing to stop. Then the next page sends the place that hurts as a plain report: nothing on the
 * device may say that it was urgent, so the rest does not start, but the moves that load the place stay away.
 */
export function sendPain(owner: string, told: Omit<PainRequest, "at">, workoutId: Id | null, onSaved?: () => void): Promise<void> {
  const at = new Date().toISOString();
  const { area, urgent, exerciseId } = told;
  const isStop = urgent && workoutId !== null;
  const kept: KeptReport = { owner, area, at, ...(exerciseId && { exerciseId }) };
  if (!isStop) keepReport(kept);
  else keepStopped(owner, workoutId, at);
  return deliver(owner, { ...told, at }, {
    onDone() {
      if (!isStop) dropReport(kept);
      else settleStopped(workoutId);
      onSaved?.();
    },
    onLost() {
      if (!isStop) dropReport(kept);
      else sendStop(owner, workoutId, at);
    },
  });
}

/** Sends what an earlier page left behind. */
export function resumeReports(owner: string, onSaved?: (home: HomeView) => void): void {
  for (const kept of keptReports(owner)) {
    const { area, at, exerciseId } = kept;
    if (underWay.has(at)) continue;
    void deliver(owner, { area, at, urgent: false, source: "log", ...(exerciseId && { exerciseId }) }, {
      onDone(home) {
        dropReport(kept);
        if (home) onSaved?.(home);
      },
      onLost: () => dropReport(kept),
    });
  }
}
