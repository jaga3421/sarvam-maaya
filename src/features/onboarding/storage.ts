import { isSetupOf, mayBePerson, SETUP } from "../person";
import { type Draft, emptyDraft, PAGE } from "./draft";

// In localStorage, so that somebody who leaves can go on later. It names its person, and person.ts drops it when
// somebody else signs in, and after a day.

export interface Saved { page: number; draft: Draft }

/** The draft of this person, "done" once they have finished, or null. A draft of someone else, or an old one, is ignored. */
export function readSaved(owner: string): Saved | "done" | null {
  try {
    const saved = JSON.parse(localStorage.getItem(SETUP) ?? "null");
    if (!isSetupOf(owner, saved)) return null;
    if (saved.done === true) return "done";
    if (typeof saved.draft !== "object" || saved.draft === null) return null;
    const page = Number.isInteger(saved.page) && saved.page >= 1 && saved.page <= PAGE.last ? saved.page : 1;
    return { page, draft: { ...emptyDraft("Asia/Kolkata"), ...saved.draft } };
  } catch {
    return null;
  }
}

const write = (owner: string, value: object): void => {
  // An open page of somebody who has left must not leave this behind for the next one.
  if (!mayBePerson(owner)) return;
  try {
    localStorage.setItem(SETUP, JSON.stringify({ owner, at: Date.now(), ...value }));
  } catch {
    // Storage can be off or full. Then the answers live as long as the page.
  }
};

export const writeSaved = (owner: string, saved: Saved): void => write(owner, saved);
/** For someone who leaves before the end. */
export const clearSaved = (): void => {
  try {
    localStorage.removeItem(SETUP);
  } catch {
    // Without storage nothing was kept.
  }
};
/** Drops the answers but keeps a mark, because Back can bring this page up again as it was before the save. */
export const writeDone = (owner: string): void => write(owner, { done: true });
