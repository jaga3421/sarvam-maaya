import type { Ctx } from './ctx';
import { DomainError } from './errors';
import { LIMITS } from './limits';
import { addMinutes, addSeconds, localDate, toInstant } from './time';
import { assertCallTransition } from './transitions';
import type { Call, CallKind, Id, Instant, Profile, UserDoc, Workout } from './types';

const KINDS: CallKind[] = ['pre_workout', 'reminder', 'post_workout'];

export const isOpen = (call: Call): boolean =>
  call.state === 'scheduled' || call.state === 'ringing' || call.state === 'in_call';

const NOT_CLOSED: readonly Workout['state'][] = ['planned', 'confirmed', 'in_progress'];

/**
 * Whether the person can tell the coach what they did. Not when sets were counted in the app: those are more exact than
 * what somebody remembers, and they wait there to be saved.
 */
export const canTell = ({ profile, sets }: UserDoc, { id, state, date }: Workout, now: Instant): boolean =>
  !!profile && NOT_CLOSED.includes(state) && date <= localDate(now, profile.timeZone) && !sets.some(({ workoutId }) => workoutId === id);

/** The workout of today that has begun or is due, and that the person can ask the coach to save. */
export const toTell = (doc: UserDoc, now: Instant): Workout | undefined => doc.workouts.findLast((workout) =>
  (workout.state === 'in_progress' || workout.startAt <= now) && workout.date === localDate(now, doc.profile?.timeZone ?? 'UTC') && canTell(doc, workout, now));

/** The workout as it stands now: a change of date closes the old one and makes a copy. */
export function currentWorkout(doc: UserDoc, workoutId: Id): Workout | undefined {
  let workout = doc.workouts.find((item) => item.id === workoutId);
  while (workout?.state === 'moved') {
    const { id } = workout;
    const copy = doc.workouts.find((item) => item.movedFrom === id);
    if (!copy) break;
    workout = copy;
  }
  return workout;
}

/** When the calls of a workout are due. The reminder is null when it would add nothing. */
export function callTimes(workout: Workout, profile: Profile): Record<'pre_workout' | 'post_workout', Instant> & { reminder: Instant | null } {
  const callTime = toInstant(workout.date, profile.callTime, profile.timeZone);
  const latest = addMinutes(workout.startAt, -LIMITS.preCallLeadMinutes);
  const before = callTime < latest ? callTime : latest;
  const reminder = addMinutes(workout.startAt, -profile.reminderMinutes);
  return {
    pre_workout: before,
    reminder: before > addMinutes(reminder, -LIMITS.reminderGapMinutes) ? null : reminder,
    post_workout: addMinutes(workout.startAt, profile.callAfterMinutes ?? LIMITS.postCallAfterStartMinutes),
  };
}

/** Whether someone rests after an urgent pain report. Until it ends, only calls they ask for may ring. */
export const isResting = (doc: UserDoc, now: Instant): boolean => doc.restUntil !== undefined && now < doc.restUntil;

/**
 * The planned calls of one workout, without any whose time has passed or falls before `restUntil`. The caller
 * checks the calls consent.
 */
export function callsFor(workout: Workout, profile: Profile, ctx: Ctx, restUntil: UserDoc['restUntil']): Call[] {
  const due = callTimes(workout, profile);
  return KINDS.flatMap((kind): Call[] => {
    const dueAt = due[kind];
    if (dueAt === null || dueAt < ctx.now || (restUntil && dueAt < restUntil)) return [];
    return [{ id: ctx.newId(), workoutId: workout.id, kind, dueAt, state: 'scheduled', attempt: 1, origin: 'plan', events: [] }];
  });
}

/**
 * Brings one workout's planned calls in line with its start and the profile's times. A call whose time
 * changed becomes `moved`. Calls the user asked for stay. A first call that happened is not repeated; a
 * reminder is, when the workout now needs one at another time.
 */
export function retimeCalls(
  calls: Call[], workout: Workout, profile: Profile, ctx: Ctx, restUntil: UserDoc['restUntil'],
  kinds: readonly CallKind[] = KINDS,
): Call[] {
  const due = callTimes(workout, profile);
  const mine = (call: Call) => call.workoutId === workout.id && kinds.includes(call.kind);
  const stale = (call: Call) =>
    mine(call) && call.state === 'scheduled' && call.origin === 'plan' && call.dueAt !== due[call.kind];
  const covers = (call: Call) => call.state === 'completed'
    ? call.kind === 'pre_workout' || call.dueAt === due[call.kind]
    : isOpen(call) && !stale(call);
  const covered = calls.filter((call) => mine(call) && covers(call)).map((call) => call.kind);
  const fresh = callsFor(workout, profile, ctx, restUntil)
    .filter((call) => kinds.includes(call.kind) && !covered.includes(call.kind));
  return [...replaceCalls(calls, stale, fresh), ...fresh];
}

/** Marks the matching calls `moved`, each pointing at the new call of its kind. */
export function replaceCalls(calls: Call[], matches: (call: Call) => boolean, fresh: readonly Call[]): Call[] {
  return calls.map((call): Call => {
    if (!matches(call)) return call;
    const next = fresh.find((other) => other.kind === call.kind);
    return { ...call, state: 'moved', ...(next && { replacedBy: next.id }) };
  });
}

/** Cancels the calls of a closed workout that nobody has answered. A call in progress runs to its end. */
export function cancelCalls(calls: Call[], workoutId: Id): Call[] {
  return calls.map((call) => call.workoutId === workoutId && (call.state === 'scheduled' || call.state === 'ringing')
    ? { ...call, state: 'cancelled' } : call);
}

/**
 * Turns a scheduled call into a ringing one. Throws CALL_CLOSED if it cannot ring or is not due yet, and
 * CALL_BUSY while another call rings or runs. A call the user asked for need not be due, and may ring during rest.
 */
export function claimCall(doc: UserDoc, ctx: Ctx, callId: Id): { doc: UserDoc; result: Call } {
  const call = doc.calls.find((item) => item.id === callId);
  if (!call) throw new DomainError('NOT_FOUND');
  assertCallTransition(call, 'ringing');
  if (call.origin !== 'manual') {
    if (call.dueAt > ctx.now) throw new DomainError('CALL_CLOSED', { reason: 'not_due' });
    if (isResting(doc, ctx.now)) throw new DomainError('CALL_CLOSED', { reason: 'resting' });
  }
  if (doc.calls.some((other) => other.state === 'ringing' || other.state === 'in_call')) throw new DomainError('CALL_BUSY');
  const result: Call = { ...call, state: 'ringing', ringingAt: ctx.now };
  return { doc: { ...doc, calls: doc.calls.map((item) => item.id === callId ? result : item) }, result };
}

/**
 * Plans the call the user asked for. It takes over the waiting call of that kind, so the coach does not ring for
 * the same thing twice, and becomes `manual`: it may ring early and during rest.
 */
export function askForCall(
  doc: UserDoc, ctx: Ctx, { kind, delaySeconds }: { kind: 'pre_workout' | 'post_workout'; delaySeconds: number },
): { doc: UserDoc; result: Call } {
  if (!doc.profile) throw new DomainError('PROFILE_NEEDED');
  if (!doc.consents.calls?.granted) throw new DomainError('CONSENT_NEEDED');
  if (doc.calls.some((call) => call.state === 'ringing' || call.state === 'in_call')) throw new DomainError('CALL_BUSY');

  const today = localDate(ctx.now, doc.profile.timeZone);
  const byStart = [...doc.workouts].sort((a, b) => a.startAt.localeCompare(b.startAt));
  const workout = kind === 'pre_workout'
    ? byStart.find(({ state }) => state === 'planned' || state === 'confirmed' || state === 'in_progress')
    // Without a closed workout, the one of today that the person wants to tell about.
    : byStart.findLast(({ state, date }) => date === today && (state === 'done' || state === 'skipped'))
      ?? toTell(doc, ctx.now);
  if (!workout) throw new DomainError('NOT_FOUND');

  const waiting = doc.calls.find((call) => call.workoutId === workout.id && call.kind === kind && call.state === 'scheduled');
  const dueAt = addSeconds(ctx.now, delaySeconds);
  const result: Call = waiting ? { ...waiting, origin: 'manual', dueAt } : {
    id: ctx.newId(), workoutId: workout.id, kind, dueAt, state: 'scheduled', attempt: 1, origin: 'manual', events: [],
  };
  const calls = waiting ? doc.calls.map((call) => call === waiting ? result : call) : [...doc.calls, result];
  return { doc: { ...doc, calls }, result };
}

/** The normal ring goes first, because only that one sends a push. */
const LOST_AFTER_SECONDS = 15;

/**
 * Whether the timer may ring this call. A call the person asked for has a ring of its own, so it only gets one here when
 * that was lost. Nobody is called or reminded about a workout they have already begun.
 */
export function mayRingAlone(doc: UserDoc, call: Call, now: Instant): boolean {
  if (call.origin === 'manual') return addSeconds(call.dueAt, LOST_AFTER_SECONDS) <= now;
  const workout = doc.workouts.find(({ id }) => id === call.workoutId);
  return !!workout && (call.kind === 'post_workout' || workout.state === 'planned' || workout.state === 'confirmed');
}

/**
 * Rings a call whose own ring got lost: one the user asked for, or the second call of a done workout. Other
 * calls only ring by themselves when there is a timer. Returns the same document when there is none.
 */
export function claimLostCall(doc: UserDoc, ctx: Ctx, hasTimer = false): UserDoc {
  if (doc.calls.some((call) => call.state === 'ringing' || call.state === 'in_call')) return doc;
  const isDone = (id: Id) => doc.workouts.some((workout) => workout.id === id && workout.state === 'done');
  const lost = doc.calls.find((call) => call.state === 'scheduled' && addSeconds(call.dueAt, LOST_AFTER_SECONDS) <= ctx.now
    && (call.origin === 'manual' || (!isResting(doc, ctx.now) && call.kind !== 'reminder'
      && (hasTimer ? mayRingAlone(doc, call, ctx.now) : call.kind === 'post_workout' && isDone(call.workoutId)))));
  return lost ? claimCall(doc, ctx, lost.id).doc : doc;
}
