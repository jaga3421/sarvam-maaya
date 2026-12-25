// Which person this browser works for, as the server's mark for them. It says nothing about them. Other tabs see it
// too, so what one of them still has to send stops when somebody else signs in.

const PERSON = "maaya.person";
/** What a page could not send before it closed. See unsent.ts. */
export const UNSENT = "maaya.unsent";

export function rememberPerson(owner: string): void {
  try {
    localStorage.setItem(PERSON, owner);
  } catch { /* then only the server's own check is left */ }
}

/** Call it when a person leaves and when the next one has signed in. */
export function forgetPerson(): void {
  try {
    localStorage.removeItem(PERSON);
    localStorage.removeItem(UNSENT);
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
