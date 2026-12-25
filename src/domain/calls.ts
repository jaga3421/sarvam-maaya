import type { Ctx } from './ctx';
import { LIMITS } from './limits';
import { addMinutes, toInstant } from './time';
import type { Call, CallKind, Instant, Profile, Workout } from './types';

const KINDS: CallKind[] = ['pre_workout', 'reminder', 'post_workout'];

function dueTimes(workout: Workout, profile: Profile): Record<CallKind, Instant> {
  const callTime = toInstant(workout.date, profile.callTime, profile.timeZone);
  const latest = addMinutes(workout.startAt, -LIMITS.preCallLeadMinutes);
  return {
    pre_workout: callTime < latest ? callTime : latest,
    reminder: addMinutes(workout.startAt, -profile.reminderMinutes),
    post_workout: addMinutes(workout.startAt, LIMITS.postCallAfterStartMinutes),
  };
}

/** The planned calls of one workout, without any whose time has passed. The caller checks the calls consent. */
export function callsFor(workout: Workout, profile: Profile, ctx: Ctx): Call[] {
  const due = dueTimes(workout, profile);
  return KINDS.filter((kind) => due[kind] >= ctx.now).map((kind) => ({
    id: ctx.newId(), workoutId: workout.id, kind, dueAt: due[kind],
    state: 'scheduled', attempt: 1, origin: 'plan', events: [],
  }));
}

/**
 * Brings one workout's planned calls in line with its start and the profile's times. A call whose time
 * changed becomes `moved`. Calls the user asked for stay, and a call that already happened is not repeated.
 */
export function retimeCalls(calls: Call[], workout: Workout, profile: Profile, ctx: Ctx): Call[] {
  const due = dueTimes(workout, profile);
  const stale = (call: Call) => call.workoutId === workout.id && call.state === 'scheduled'
    && call.origin === 'plan' && call.dueAt !== due[call.kind];
  const covered = new Set(calls
    .filter((call) => call.workoutId === workout.id && !stale(call)
      && ['scheduled', 'ringing', 'in_call', 'completed'].includes(call.state))
    .map((call) => call.kind));
  const fresh = callsFor(workout, profile, ctx).filter((call) => !covered.has(call.kind));
  const updated = calls.map((call): Call => {
    if (!stale(call)) return call;
    const next = fresh.find((other) => other.kind === call.kind);
    return { ...call, state: 'moved', ...(next && { replacedBy: next.id }) };
  });
  return [...updated, ...fresh];
}
