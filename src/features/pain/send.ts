import type { PainRequest } from "@/contracts/workouts";
import { api, ApiError } from "../api";

const AGAIN_MS = 5_000;

/**
 * Saves the report and keeps trying while the page is open. Resolves after the first try, whatever came of it,
 * because the person must get the advice either way.
 */
export async function sendPain(report: PainRequest): Promise<void> {
  try {
    await api.reportPain(report);
  } catch (error) {
    if (error instanceof ApiError && !error.retryable) return;
    setTimeout(() => void sendPain(report), AGAIN_MS);
  }
}
