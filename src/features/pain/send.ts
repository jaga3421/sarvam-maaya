import type { PainRequest } from "@/contracts/workouts";
import { api } from "../api";
import { post } from "../outbox";

const SOON_MS = 3_000;

/** Waits for `work`, but not for long, because advice must not wait for a slow server. The work goes on. */
export const soon = (work: Promise<unknown>): Promise<unknown> =>
  Promise.race([work, new Promise((resolve) => setTimeout(resolve, SOON_MS))]);

/**
 * Saves the report, before anything else that still waits, and keeps trying. Resolves after the first try, whatever
 * came of it, because the person must get the advice either way.
 */
export const sendPain = (owner: string, report: PainRequest, onSaved?: () => void): Promise<void> =>
  post({ owner, send: () => api.reportPain(report, owner), onDone: onSaved }, { isFirst: true });
