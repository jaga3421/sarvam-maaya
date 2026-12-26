import { api } from "../api";

/** The last change on this page. A page may not be sent while it is on its way. */
let saving: Promise<unknown> = Promise.resolve();

type Listener = (granted: boolean) => void;
const listeners = new Set<Listener>();
const tell = (granted: boolean) => listeners.forEach((listener) => listener(granted));
/** Tells the other parts of this page about a change. Gives back what ends it. */
export function onPermission(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Taking it back counts from the tap on, and giving it only when it is saved. */
export function savePermission(granted: boolean): Promise<unknown> {
  if (!granted) tell(false);
  const change = api.setConsent({ kind: "documents", granted }).then(() => {
    if (granted) tell(true);
  });
  saving = change.catch(() => {});
  return change;
}

/** Asked of the server each time, because another tab can have taken it back. Throws without an answer. */
export async function isPermitted(): Promise<boolean> {
  await saving;
  return (await api.getProfile()).consents.documents?.granted ?? false;
}
