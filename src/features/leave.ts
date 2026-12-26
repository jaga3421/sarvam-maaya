import { api } from "./api";
import { forgetPerson, markLeftovers } from "./person";
import { forget } from "./push/subscription";
import { clearProgress } from "./workout/storage";

/** Longer than the request in `forget` may take, so that one can still give up the address. */
const FORGET_MS = 5_000;

/**
 * Ends the session and opens the sign-in page. Everything that lets a person leave uses this, because this device
 * must stop ringing for them first: the session is what allows it. Trouble with that never keeps anyone here.
 */
export async function leave(): Promise<void> {
  await Promise.race([forget().catch(() => {}), new Promise((resolve) => setTimeout(resolve, FORGET_MS))]);
  await api.endSession();
  clearProgress();
  forgetPerson();
  markLeftovers();   // another tab can still write its progress after this
  window.location.assign("/login");   // a full load, so nothing of this session stays in memory
}
