import { canTell } from './calls';
import { isShortCall } from './demo';
import type { Call, Instant, UserDoc, Workout } from './types';

// How the coach holds the call after a workout. `short`: the sample person whose day is done. `save`: nothing is logged
// yet, so the coach asks what was done and saves it. `normal`: all others, such as a workout that is logged already.

export type CallStyle = 'short' | 'save' | 'normal';

/** Whether the log of this workout was told in this very call. Then a correction may still change it. */
const wasToldIn = ({ events }: Pick<Call, 'events'>, { state, log }: Workout): boolean =>
  state === 'done' && log?.source === 'voice' && events.some(({ action, response }) => action === 'save_and_advise' && response.ok === true);

export function callStyle(doc: UserDoc, workout: Workout, now: Instant, call: Pick<Call, 'events'>): CallStyle {
  if (isShortCall(doc, workout)) return 'short';
  return canTell(doc, workout, now) || wasToldIn(call, workout) ? 'save' : 'normal';
}
