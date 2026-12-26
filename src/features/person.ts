// Which person this browser works for, as the server's mark for them. It says nothing about them. Other tabs see it
// too, so what one of them still has to send stops when somebody else signs in.

const PERSON = "maaya.person";
/** What a page could not send before it closed. See unsent.ts. */
export const UNSENT = "maaya.unsent";
/** Workouts that the server must still close. See stopped.ts. */
export const STOPPED = "maaya.stopped";

export function rememberPerson(owner: string): void {
  try {
    localStorage.setItem(PERSON, owner);
  } catch { /* then only the server's own check is left */ }
}

/** Pain reports that the server does not have yet. See pain/kept.ts. */
export const REPORTS = "maaya.reports";
/** The last call whose urgent advice was read here. See pain/seen.ts. */
export const SEEN = "maaya.seen";

/** Call it when a person leaves and when the next one has signed in. */
export function forgetPerson(): void {
  try {
    localStorage.removeItem(PERSON);
    localStorage.removeItem(UNSENT);
    localStorage.removeItem(STOPPED);
    localStorage.removeItem(REPORTS);
    localStorage.removeItem(SEEN);
  } catch { /* then nothing was kept either */ }
}

/**
 * False only when somebody else is known to be signed in. Without a mark, for example because the storage is full, the
 * answer is yes: the request then names its person, and the server refuses it for anybody else.
 */
export function mayBePerson(owner: string): boolean {
  try {
    const stored = localStorage.getItem(PERSON);
    return stored === null || stored === owner;
  } catch {
    return true;
  }
}
