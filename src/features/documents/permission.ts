import type { Api } from "../api";

/** Gives back true when it stopped a page that was on its way. */
type Listener = (granted: boolean) => boolean | void;

interface State {
  /** The last change on this page. A page may not be sent while it is on its way. */
  saving: Promise<unknown>;
  latest: number;
  wasTakenBack: boolean;
  /** The answer on its way, also after the switch that gave it is gone, as when a sheet opens. */
  pending: boolean | null;
  /** What the server had when it last said so. */
  known: boolean;
  listeners: Set<Listener>;
}
/** Apart for each person, because the next one can come without a new load of the page. */
const states = new Map<string | null, State>();
/** For a change or a listener. The getters below make none, because the server draws the page for everybody. */
function stateOf({ owner }: Api): State {
  const state = states.get(owner) ?? { saving: Promise.resolve(), latest: 0, wasTakenBack: false, pending: null, known: false, listeners: new Set() };
  states.set(owner, state);
  return state;
}

export const STOPPED = "Stopped, because you turned off reading from photos.";
/** From the tap that takes it back until it is given again on this page, also when that tap could not be saved. */
export const isTakenBack = ({ owner }: Api): boolean => states.get(owner)?.wasTakenBack ?? false;

/** What a switch shows before the server is asked, or null when it has to wait. */
export const answerOnItsWay = ({ owner }: Api): boolean | null => states.get(owner)?.pending ?? null;
/** What a switch goes back to when an answer could not be saved. */
export const lastSaved = ({ owner }: Api): boolean => states.get(owner)?.known ?? false;

const tell = ({ listeners }: State, granted: boolean): boolean => [...listeners].map((listener) => listener(granted)).includes(true);
/** Tells the other parts of this page about a change. Gives back what ends it. */
export function onPermission(api: Api, listener: Listener): () => void {
  const { listeners } = stateOf(api);
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Taking it back counts from the tap on, and giving it only when it is saved. The server gets them in the order of the taps. */
export function savePermission(api: Api, granted: boolean, onStopped?: () => void): Promise<unknown> {
  const state = stateOf(api);
  const number = ++state.latest;
  state.wasTakenBack = !granted;
  state.pending = granted;
  if (!granted && tell(state, false)) onStopped?.();
  const change = state.saving.then(() => api.setConsent({ kind: "documents", granted })).then(() => {
    state.known = granted;
    if (granted && number === state.latest) tell(state, true);
  }).finally(() => {
    if (number === state.latest) state.pending = null;
  });
  state.saving = change.catch(() => {});
  return change;
}

/**
 * Asked of the server each time, because another tab can have taken it back. Asks again when the answer changed here
 * meanwhile. Throws without an answer.
 */
export async function isPermitted(api: Api): Promise<boolean> {
  const state = stateOf(api);
  let number: number;
  let granted: boolean;
  do {
    number = state.latest;
    await state.saving;
    granted = (await api.getProfile()).consents.documents?.granted ?? false;
  } while (number !== state.latest);
  return (state.known = granted);
}
