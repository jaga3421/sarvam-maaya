import { type Draft, emptyDraft, PLAN } from "./draft";

const KEY = "maaya.setup";

export interface Saved { step: number; draft: Draft }

/** The draft of this person, "done" once they have finished, or null. A draft of someone else is ignored. */
export function readSaved(userId: string): Saved | "done" | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    if (saved?.userId !== userId) return null;
    if (saved.done === true) return "done";
    if (typeof saved.draft !== "object" || saved.draft === null) return null;
    const step = Number.isInteger(saved.step) && saved.step >= 1 && saved.step <= PLAN ? saved.step : 1;
    return { step, draft: { ...emptyDraft("Asia/Kolkata"), ...saved.draft } };
  } catch {
    return null;
  }
}

const write = (value: unknown): void => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Storage can be off or full. Then the answers live as long as the page.
  }
};

export const writeSaved = (userId: string, saved: Saved): void => write({ userId, ...saved });
/** For someone who leaves before the end. */
export const clearSaved = (): void => write(null);
/** Drops the answers but keeps a mark, because Back can bring this page up again as it was before the save. */
export const writeDone = (userId: string): void => write({ userId, done: true });
