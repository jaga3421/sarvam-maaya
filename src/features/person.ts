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
 * "1" when a pain report was dropped here unsaved, "closed" when somebody has read that about one that is still kept.
 * It names nobody and not what it was, because the next person sees it too. See UnsavedNote.tsx.
 */
const UNSAVED = "maaya.unsaved";
/** The answers of a setup that is not finished, with their person. See onboarding/storage.ts. */
export const SETUP = "maaya.setup";
/** Name, date of birth and body numbers do not wait longer than this on a device that others may use. */
const SETUP_MS = 24 * 60 * 60 * 1000;
/** Of this person, and not too old. */
export const isSetupOf = (owner: string, kept: { owner?: unknown; at?: unknown } | null): boolean =>
  kept?.owner === owner && typeof kept.at === "number" && Date.now() - kept.at < SETUP_MS;

const listeners = new Set<() => void>();
export function onUnsaved(tell: () => void): () => void {
  listeners.add(tell);
  window.addEventListener("storage", tell);
  return () => {
    listeners.delete(tell);
    window.removeEventListener("storage", tell);
  };
}
const markOf = (): string | null => {
  try {
    return localStorage.getItem(UNSAVED);
  } catch {
    return null;
  }
};
function setMark(mark: string | null): void {
  try {
    if (mark === null) localStorage.removeItem(UNSAVED);
    else localStorage.setItem(UNSAVED, mark);
  } catch { /* then nothing was kept either */ }
  listeners.forEach((tell) => tell());
}
const keepsReports = () => [REPORTS, STOPPED].some((key) => itemsOf(key).length > 0);

/** A report of somebody who is no longer here was dropped. */
export const hasDropped = (): boolean => markOf() === "1";
/** The same, or one is still kept for the person who made it. For a page without a session. */
export const hasUnsaved = (): boolean => hasDropped() || (markOf() === null && keepsReports());
export const closeUnsaved = (): void => setMark(keepsReports() ? "closed" : null);
/** Before a report goes that the server never got. Whoever closed the words about it need not read them again. */
export const markDropped = (): void => setMark(markOf() === "closed" ? null : "1");
/** A new report is kept, and nobody has been told about that one. */
export const reopenUnsaved = (): void => {
  if (markOf() === "closed") setMark(null);
};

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

/** The server takes no report that is older. */
export const REPORT_MS = 48 * 60 * 60 * 1000;
const isOld = (item: { at?: unknown } | null) => !(Date.now() - Date.parse(String(item?.at)) < REPORT_MS);

/**
 * Every page of a signed-in person does this first. Somebody who logs in to an account can be the one from before, so the
 * sign-in page removes nothing. What the person before left without a mark goes now. The rest names its person. See unsent.ts.
 */
export function rememberPerson(owner: string): void {
  try {
    dropSetup(owner);
    const before = localStorage.getItem(PERSON);
    if (before !== null && before !== owner) {
      markLeftovers();
      localStorage.removeItem(SEEN);
    }
    // These go in a moment, unsent: see pain/kept.ts and stopped.ts.
    const isForeign = (item: { owner?: unknown } | null) => item?.owner !== owner;
    if (itemsOf(REPORTS).some((item) => isForeign(item) || isOld(item)) || itemsOf(STOPPED).some(isForeign)) markDropped();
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
/** Drops the answers of somebody else's setup, and old ones. */
function dropSetup(owner: string): void {
  let kept: { owner?: unknown; at?: unknown } | null = null;
  try {
    kept = JSON.parse(localStorage.getItem(SETUP) ?? "null");
  } catch { /* damaged, so it goes too */ }
  if (!isSetupOf(owner, kept)) localStorage.removeItem(SETUP);
}
/** Each of these is a list, whose items name their person. A damaged one is of no use to anybody. */
function itemsOf(key: string): ({ owner?: unknown; at?: unknown } | null)[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}

/** Call it when a person leaves and when the next one has signed in. */
export function forgetPerson(): void {
  if (keepsReports()) markDropped();
  try {
    localStorage.removeItem(PERSON);
    localStorage.removeItem(UNSENT);
    localStorage.removeItem(STOPPED);
    localStorage.removeItem(REPORTS);
    localStorage.removeItem(SEEN);
    localStorage.removeItem(SETUP);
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
