import { cancelCalls, retimeCalls } from './calls';
import type { Ctx } from './ctx';
import type { Consents, UserDoc } from './types';

/**
 * Saves an answer. The same answer again keeps the time of the first one. Agreeing to calls, the first time
 * too, plans the calls of every active workout. Taking it back cancels those nobody has answered.
 */
export function setConsent(
  doc: UserDoc, ctx: Ctx, { kind, granted }: { kind: keyof Consents; granted: boolean },
): UserDoc {
  if (doc.consents[kind]?.granted === granted) return doc;
  const next: UserDoc = { ...doc, consents: { ...doc.consents, [kind]: { granted, at: ctx.now } } };
  const { profile } = doc;
  if (kind !== 'calls' || !profile) return next;

  let { calls } = doc;
  for (const workout of doc.workouts) {
    const isActive = ['planned', 'confirmed', 'in_progress'].includes(workout.state);
    if (!granted) calls = cancelCalls(calls, workout.id);
    else if (isActive) calls = retimeCalls(calls, workout, profile, ctx, doc.restUntil);
  }
  return { ...next, calls };
}
