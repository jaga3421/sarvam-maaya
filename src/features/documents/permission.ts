import { api } from "../api";

/** The last change on this page. A page may not be sent while it is on its way. */
let saving: Promise<unknown> = Promise.resolve();
let latest = 0;
let wasTakenBack = false;
/** The answer on its way, also after the switch that gave it is gone, as when a sheet opens. */
let pending: boolean | null = null;
/** What the server had when it last said so. */
let known = false;

export const STOPPED = "Stopped, because you turned off reading from photos.";
/** From the tap that takes it back until it is given again on this page, also when that tap could not be saved. */
export const isTakenBack = (): boolean => wasTakenBack;

/** What a switch shows before the server is asked, or null when it has to wait. */
export const answerOnItsWay = (): boolean | null => pending;
/** What a switch goes back to when an answer could not be saved. */
export const lastSaved = (): boolean => known;

/** Gives back true when it stopped a page that was on its way. */
type Listener = (granted: boolean) => boolean | void;
const listeners = new Set<Listener>();
const tell = (granted: boolean): boolean => [...listeners].map((listener) => listener(granted)).includes(true);
/** Tells the other parts of this page about a change. Gives back what ends it. */
export function onPermission(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Taking it back counts from the tap on, and giving it only when it is saved. The server gets them in the order of the taps. */
export function savePermission(granted: boolean, onStopped?: () => void): Promise<unknown> {
  const number = ++latest;
  wasTakenBack = !granted;
  pending = granted;
  if (!granted && tell(false)) onStopped?.();
  const change = saving.then(() => api.setConsent({ kind: "documents", granted })).then(() => {
    known = granted;
    if (granted && number === latest) tell(true);
  }).finally(() => {
    if (number === latest) pending = null;
  });
  saving = change.catch(() => {});
  return change;
}

/**
 * Asked of the server each time, because another tab can have taken it back. Asks again when the answer changed here
 * meanwhile. Throws without an answer.
 */
export async function isPermitted(): Promise<boolean> {
  let number: number;
  let granted: boolean;
  do {
    number = latest;
    await saving;
    granted = (await api.getProfile()).consents.documents?.granted ?? false;
  } while (number !== latest);
  return (known = granted);
}
