import type { Id } from "@/domain/types";
import { SEEN } from "../person";
import type { Pain } from "./PainQuestions";

// The coach can save an urgent report after the person has left the call. The next look at the server shows the advice,
// once. Only the ID of the call stays in the browser.

/** The advice is the same whatever hurts. */
export const URGENT: Pain = { area: "other", urgent: true };

/** Also without storage it is shown only once on a page. */
let last: Id | null = null;

export function isSeen(callId: Id): boolean {
  if (last === callId) return true;
  try {
    return localStorage.getItem(SEEN) === callId;
  } catch {
    return false;
  }
}
export function markSeen(callId: Id): void {
  last = callId;
  try {
    localStorage.setItem(SEEN, callId);
  } catch { /* then this page remembers it */ }
}
