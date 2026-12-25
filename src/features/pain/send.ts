import type { PainRequest } from "@/contracts/workouts";
import { api } from "../api";
import { post } from "../outbox";

/**
 * Saves the report, before anything else that still waits, and keeps trying. Resolves after the first try, whatever
 * came of it, because the person must get the advice either way.
 */
export const sendPain = (owner: string, report: PainRequest, onSaved?: () => void): Promise<void> =>
  post({ owner, send: () => api.reportPain(report, owner), onDone: onSaved }, { isFirst: true });
