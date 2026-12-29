import type { Id } from "@/domain/types";

// A call that the person has asked for by a tap is answered by that tap. Only for as long as this page stays open: after
// a reload it rings like any other call.

let pickedUp: Id | null = null;

export const pickUp = (callId: Id): void => void (pickedUp = callId);
/** Whether a tap has already answered this call. True once only. */
export function isPickedUp(callId: Id): boolean {
  if (pickedUp !== callId) return false;
  pickedUp = null;
  return true;
}
