import type { Api } from "./api";
import { clearSaved } from "./onboarding/storage";
import { forgetOnly, forgetPerson, markLeftovers } from "./person";
import { forget, forgetAddress } from "./push/subscription";
import { clearProgress } from "./workout/storage";

/** Longer than the request in `forget` may take, so that one can still give up the address. */
const FORGET_MS = 5_000;

/**
 * Ends the session and opens the sign-in page. Everything that lets a person leave uses this, because this device
 * must stop ringing for them first: the session is what allows it. Trouble with that never keeps anyone here. Only the
 * person of the page can leave: whoever signed in meanwhile stays.
 */
export async function leave(api: Api): Promise<void> {
  await Promise.race([forget(api.owner).catch(() => {}), new Promise((resolve) => setTimeout(resolve, FORGET_MS))]);
  await api.endSession();
  clearProgress();
  forgetPerson();
  markLeftovers();   // another tab can still write its progress after this
  window.location.assign("/login");   // a full load, so nothing of this session stays in memory
}

/** After the server has deleted everything about this person: this device keeps nothing either. */
export async function forgetDeleted(owner: string): Promise<void> {
  // First what needs no waiting, because another part of the page can open the sign-in page at any moment.
  if (forgetOnly(owner)) {
    clearProgress();
    markLeftovers();
  }
  clearSaved();
  await Promise.race([forgetAddress(owner).catch(() => {}), new Promise((resolve) => setTimeout(resolve, FORGET_MS))]);
  window.location.assign("/login?deleted");
}
