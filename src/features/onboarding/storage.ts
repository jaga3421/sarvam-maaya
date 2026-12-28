import { type Draft, emptyDraft, PAGE } from "./draft";

const KEY = "maaya.setup";   // in localStorage, so that somebody who leaves can go on later

export interface Saved { page: number; draft: Draft }

/** The draft of this person, "done" once they have finished, or null. A draft of someone else is ignored. */
export function readSaved(userId: string): Saved | "done" | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (saved?.userId !== userId) return null;
    if (saved.done === true) return "done";
    if (typeof saved.draft !== "object" || saved.draft === null) return null;
    const page = Number.isInteger(saved.page) && saved.page >= 1 && saved.page <= PAGE.last ? saved.page : 1;
    return { page, draft: { ...emptyDraft("Asia/Kolkata"), ...saved.draft } };
  } catch {
    return null;
  }
}

const write = (value: unknown): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Storage can be off or full. Then the answers live as long as the page.
  }
};

export const writeSaved = (userId: string, saved: Saved): void => write({ userId, ...saved });
/** For someone who leaves before the end. */
export const clearSaved = (): void => {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Without storage nothing was kept.
  }
};
/** Drops the answers but keeps a mark, because Back can bring this page up again as it was before the save. */
export const writeDone = (userId: string): void => write({ userId, done: true });
