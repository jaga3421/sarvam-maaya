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

export function isPerson(owner: string): boolean {
  try {
    return localStorage.getItem(PERSON) === owner;
  } catch {
    return true;
  }
}
