// Which person this browser works for, as the server's mark for them. It says nothing about them. Other tabs see it
// too, so what one of them still has to send stops when somebody else signs in.

const PERSON = "maaya.person";
/** What a page could not send before it closed. See unsent.ts. */
export const UNSENT = "maaya.unsent";
/** Workouts that the server must still close. See stopped.ts. */
export const STOPPED = "maaya.stopped";

/** Pain reports that the server does not have yet. See pain/kept.ts. */
export const REPORTS = "maaya.reports";
/** The last call whose urgent advice was read here. See pain/seen.ts. */
export const SEEN = "maaya.seen";

/**
 * Set for a new person, when a page of the one before can have left something behind. The page that signs in has no other
 * part in it, because its script also reaches strangers. See workout/storage.ts.
 */
export const LEFTOVERS = "maaya.leftovers";
export function markLeftovers(): void {
  try {
    localStorage.setItem(LEFTOVERS, "1");
  } catch { /* then PersonCards.tsx clears them without the mark */ }
}

/**
 * Every page of a signed-in person does this first. Somebody who comes back from Google has not been on a page that could
 * clean up, so what the person before left without a mark goes now. The rest names its person. See unsent.ts.
 */
export function rememberPerson(owner: string): void {
  try {
    const before = localStorage.getItem(PERSON);
    if (before !== null && before !== owner) {
      markLeftovers();
      localStorage.removeItem(SEEN);
    }
    localStorage.setItem(PERSON, owner);
  } catch { /* then only the server's own check is left */ }
}

/**
 * Removes only what is about this person, whose data is gone. What somebody else left here still has to be sent.
 * True unless somebody else is known to be signed in.
 */
export function forgetOnly(owner: string): boolean {
  const isMine = mayBePerson(owner);
  try {
    for (const key of [UNSENT, STOPPED, REPORTS]) {
      const others = itemsOf(key).filter((item) => item?.owner !== owner);
      if (others.length > 0) localStorage.setItem(key, JSON.stringify(others));
      else localStorage.removeItem(key);
    }
    if (isMine) [PERSON, SEEN].forEach((key) => localStorage.removeItem(key));
  } catch { /* then nothing was kept either */ }
  return isMine;
}
/** Each of these is a list, whose items name their person. A damaged one is of no use to anybody. */
function itemsOf(key: string): ({ owner?: unknown } | null)[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}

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
