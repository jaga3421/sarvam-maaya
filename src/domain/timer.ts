import { claimCall, isResting, mayRingAlone } from './calls';
import type { Ctx } from './ctx';
import { LIMITS } from './limits';
import { addMinutes, addSeconds } from './time';
import { assertCallTransition } from './transitions';
import type { Call, Instant, UserDoc } from './types';

// What the timer does every minute, 02b section 6.

/** When the timer next has something to do for this person: a call is due, or a ring or a call has gone on for too long. */
export function nextTimerAt({ calls }: Pick<UserDoc, 'calls'>): Instant | null {
  const times = calls.flatMap((call): Instant[] => {
    if (call.state === 'scheduled') return [call.dueAt];
    if (call.state === 'ringing') return [addSeconds(call.ringingAt ?? call.dueAt, LIMITS.ringSeconds)];
    return call.state === 'in_call' && call.answeredAt ? [addMinutes(call.answeredAt, LIMITS.callStaleMinutes)] : [];
  });
  return times.reduce<Instant | null>((first, at) => (first !== null && first <= at ? first : at), null);
}

/**
 * Takes what is due now: every reminder, and the earliest call if no other one rings or runs. A reminder is only a
 * notification, so it is over at once. Nothing is taken while the person rests after an urgent report, not even a call
 * they asked for. Bring the document up to date first, because that ends what is too late.
 */
export function claimDue(doc: UserDoc, ctx: Ctx): { doc: UserDoc; result: { ring: Call | null; reminders: Call[] } } {
  if (isResting(doc, ctx.now) || !doc.consents.calls?.granted) return { doc, result: { ring: null, reminders: [] } };
  const due = doc.calls.filter((call) => call.state === 'scheduled' && call.dueAt <= ctx.now && mayRingAlone(doc, call, ctx.now))
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));

  const reminders = due.filter((call) => call.kind === 'reminder').map((call): Call => {
    assertCallTransition(call, 'ringing');
    return { ...call, state: 'completed', endedAt: ctx.now };
  });
  const next: UserDoc = reminders.length === 0 ? doc
    : { ...doc, calls: doc.calls.map((call) => reminders.find(({ id }) => id === call.id) ?? call) };

  const first = due.find((call) => call.kind !== 'reminder');
  const isBusy = doc.calls.some((call) => call.state === 'ringing' || call.state === 'in_call');
  if (!first || isBusy) return { doc: next, result: { ring: null, reminders } };
  const { doc: rung, result: ring } = claimCall(next, ctx, first.id);
  return { doc: rung, result: { ring, reminders } };
}
