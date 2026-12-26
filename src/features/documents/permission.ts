import { api } from "../api";

/** The last change on this page. A page may not be sent while it is on its way. */
let saving: Promise<unknown> = Promise.resolve();
let latest = 0;
let wasTakenBack = false;

export const STOPPED = "Stopped, because you turned off reading from photos.";
/** From the tap that takes it back until it is given again on this page, also when that tap could not be saved. */
export const isTakenBack = (): boolean => wasTakenBack;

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
  if (!granted && tell(false)) onStopped?.();
  const change = saving.then(() => api.setConsent({ kind: "documents", granted })).then(() => {
    if (granted && number === latest) tell(true);
  });
  saving = change.catch(() => {});
  return change;
}

/** Asked of the server each time, because another tab can have taken it back. Throws without an answer. */
export async function isPermitted(): Promise<boolean> {
  await saving;
  return (await api.getProfile()).consents.documents?.granted ?? false;
}
