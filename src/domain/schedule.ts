import { callsFor, cancelCalls, replaceCalls, retimeCalls } from './calls';
import type { Ctx } from './ctx';
import { DomainError } from './errors';
import { LIMITS } from './limits';
import { assertRested, closeForPain, startRest } from './rest';
import { addDays, addHours, addMinutes, localDate, localTime, roundUp, sayWhen, toInstant, weekday } from './time';
import { assertWorkoutTransition } from './transitions';
import type { Call, CallKind, Id, Instant, LocalDate, LocalTime, Profile, UserDoc, Workout, WorkoutState } from './types';

export type Decision =
  | { action: 'confirm' }
  | { action: 'move'; to: { inMinutes: number } | { day: 'today' | 'tomorrow'; time?: LocalTime } }
  | { action: 'skip' };

/**
 * Sent by the app and never offered to anyone: closes a workout that must not go on, also a started one. Safe to
 * repeat, so a workout that is already closed is no error. With `restFrom` the day of rest begins then. It never
 * says why.
 */
export type Stop = { action: 'stop'; restFrom?: Instant };

export interface DecisionResult {
  workoutId: Id;                 // the new workout's ID after a change of date
  state: WorkoutState; startAt: Instant; when: string;     // sayWhen()
  shifted?: { workoutId: Id; when: string };
  /** The workout that had to make room and found no free day, so it is skipped. `when` is where it was. */
  dropped?: { workoutId: Id; when: string };
}

type Move = Extract<Decision, { action: 'move' }>;
type Outcome = { doc: UserDoc; result: DecisionResult };

const FIRST_CALL_GAP_MINUTES = 10;   // a first call closer than this to the new start is dropped

/** The new start. Throws TIME_RANGE, or TIME_PAST with a `suggestion` to read out. */
export function resolveStart(to: Move['to'], now: Instant, profile: Pick<Profile, 'timeZone' | 'workoutTime'>): Instant {
  if ('inMinutes' in to) {
    const inRange = to.inMinutes >= LIMITS.minLeadMinutes && to.inMinutes <= LIMITS.maxInMinutes;
    if (!inRange) throw new DomainError('TIME_RANGE');
    return roundUp(addMinutes(now, to.inMinutes), 5);
  }
  const tz = profile.timeZone;
  const today = localDate(now, tz);
  const date = to.day === 'today' ? today : addDays(today, 1);
  const time = to.time ?? profile.workoutTime;
  const earliest = addMinutes(now, LIMITS.minLeadMinutes);
  const startAt = toInstant(date, time, tz);
  if (startAt >= earliest) return startAt;

  // "At 4" often means the afternoon.
  const afternoon = to.time && to.time < '12:00' ? toInstant(date, addHours(to.time, 12), tz) : undefined;
  const suggested = afternoon && afternoon >= earliest ? afternoon : toInstant(addDays(today, 1), time, tz);
  throw new DomainError('TIME_PAST', { suggestion: sayWhen(suggested, now, tz) });
}

export function applyDecision(
  doc: UserDoc, ctx: Ctx, { workoutId, decision }: { workoutId: Id; decision: Decision | Stop },
): Outcome {
  const { profile } = doc;
  if (!profile) throw new DomainError('PROFILE_NEEDED');
  const workout = doc.workouts.find((item) => item.id === workoutId);
  if (!workout) throw new DomainError('NOT_FOUND');

  if (decision.action === 'move') {
    assertWorkoutTransition(workout.state, 'moved');
    const startAt = resolveStart(decision.to, ctx.now, profile);
    assertRested(doc, ctx.now, startAt);
    return localDate(startAt, profile.timeZone) === workout.date
      ? changeTime(doc, ctx, profile, workout, startAt)
      : changeDate(doc, ctx, profile, workout, startAt);
  }
  if (decision.action === 'stop') {
    const rested = decision.restFrom ? startRest(doc, ctx, profile, decision.restFrom) : doc;
    const left = rested.workouts.find((item) => item.id === workoutId)!;
    if (!isActive(left)) return finish(rested, ctx, profile, left);
    // Without a rest, or when it is over by now, only this workout ends.
    const stopped: Workout = decision.restFrom ? closeForPain(left, ctx.now) : { ...left, state: 'skipped', reason: 'user_skipped' };
    return finish({ ...replace(rested, stopped), calls: cancelCalls(rested.calls, workoutId) }, ctx, profile, stopped);
  }
  if (decision.action === 'skip') {
    if (workout.state === 'in_progress') throw new DomainError('WORKOUT_CLOSED', { from: workout.state, to: 'skipped' });
    assertWorkoutTransition(workout.state, 'skipped');
    const skipped: Workout = { ...workout, state: 'skipped', reason: 'user_skipped' };
    return finish({ ...replace(doc, skipped), calls: cancelCalls(doc.calls, workout.id) }, ctx, profile, skipped);
  }
  assertWorkoutTransition(workout.state, 'confirmed');
  if (workout.startAt < addMinutes(ctx.now, -LIMITS.confirmGraceMinutes)) throw new DomainError('TIME_PAST');
  const confirmed: Workout = { ...workout, state: 'confirmed' };
  return finish(replace(doc, confirmed), ctx, profile, confirmed);
}

const replace = (doc: UserDoc, workout: Workout): UserDoc =>
  ({ ...doc, workouts: doc.workouts.map((item) => item.id === workout.id ? workout : item) });

function finish(doc: UserDoc, ctx: Ctx, profile: Profile, workout: Workout, other: Pick<DecisionResult, 'shifted' | 'dropped'> = {}): Outcome {
  const when = sayWhen(workout.startAt, ctx.now, profile.timeZone);
  return {
    doc,
    result: { workoutId: workout.id, state: workout.state, startAt: workout.startAt, when, ...other },
  };
}

function changeTime(doc: UserDoc, ctx: Ctx, profile: Profile, workout: Workout, startAt: Instant): Outcome {
  const next: Workout = { ...workout, startAt, state: 'confirmed' };
  const latestFirstCall = addMinutes(startAt, -FIRST_CALL_GAP_MINUTES);
  const isTooLate = (call: Call) =>
    call.workoutId === workout.id && call.kind === 'pre_workout' && call.state === 'scheduled' && call.dueAt > latestFirstCall;
  let calls = doc.calls.map((call) => (isTooLate(call) ? { ...call, state: 'cancelled' as const } : call));
  // A first call that would come too late rings earlier instead, when there is still time.
  const kinds: CallKind[] = doc.calls.some(isTooLate) ? ['pre_workout', 'reminder', 'post_workout'] : ['reminder', 'post_workout'];
  if (doc.consents.calls?.granted) calls = retimeCalls(calls, next, profile, ctx, doc.restUntil, kinds);
  return finish({ ...replace(doc, next), calls }, ctx, profile, next);
}

function changeDate(doc: UserDoc, ctx: Ctx, profile: Profile, workout: Workout, startAt: Instant): Outcome {
  const date = localDate(startAt, profile.timeZone);
  const inTheWay = doc.workouts.find((item) => item.id !== workout.id && item.date === date && isActive(item));
  if (!inTheWay) {
    const moved = transfer(doc, ctx, profile, workout, startAt, 'user_moved');
    return finish(moved.doc, ctx, profile, moved.workout);
  }
  assertWorkoutTransition(inTheWay.state, 'moved');   // a workout already started stays where it is

  const freeDay = firstFreeDay(doc, profile, date, workout.id);
  if (!freeDay) {
    const dropped = { ...replace(doc, { ...inTheWay, state: 'skipped', reason: 'no_slot' }), calls: cancelCalls(doc.calls, inTheWay.id) };
    const moved = transfer(dropped, ctx, profile, workout, startAt, 'user_moved');
    const was = sayWhen(inTheWay.startAt, ctx.now, profile.timeZone);
    return finish(moved.doc, ctx, profile, moved.workout, { dropped: { workoutId: inTheWay.id, when: was } });
  }
  const ownTime = localTime(inTheWay.startAt, profile.timeZone);
  const shifted = transfer(doc, ctx, profile, inTheWay, toInstant(freeDay, ownTime, profile.timeZone), 'shifted');
  const moved = transfer(shifted.doc, ctx, profile, workout, startAt, 'user_moved');
  const when = sayWhen(shifted.workout.startAt, ctx.now, profile.timeZone);
  return finish(moved.doc, ctx, profile, moved.workout, { shifted: { workoutId: shifted.workout.id, when } });
}

const isActive = (workout: Workout): boolean =>
  workout.state === 'planned' || workout.state === 'confirmed' || workout.state === 'in_progress';

/** The first training day after `date` without an active workout. The day `leavingId` gives up counts as free. */
function firstFreeDay(doc: UserDoc, profile: Profile, date: LocalDate, leavingId: Id): LocalDate | undefined {
  for (let ahead = 1; ahead <= LIMITS.shiftSearchDays; ahead++) {
    const day = addDays(date, ahead);
    if (profile.restDays.includes(weekday(day))) continue;
    if (!doc.workouts.some((item) => item.id !== leavingId && item.date === day && isActive(item))) return day;
  }
  return undefined;
}

/** Closes a workout as `moved` and creates its copy on the new date, with its own calls. */
function transfer(
  doc: UserDoc, ctx: Ctx, profile: Profile, workout: Workout, startAt: Instant, reason: 'user_moved' | 'shifted',
): { doc: UserDoc; workout: Workout } {
  const copy: Workout = {
    id: ctx.newId(), date: localDate(startAt, profile.timeZone), startAt, state: 'planned', type: workout.type,
    items: workout.items, virtualPt: workout.virtualPt, movedFrom: workout.id, createdAt: ctx.now,
    ...(workout.ownDay !== undefined && { ownDay: workout.ownDay }),
  };
  const fresh = doc.consents.calls?.granted ? callsFor(copy, profile, ctx, doc.restUntil) : [];
  const calls = replaceCalls(doc.calls, (call) => call.workoutId === workout.id && call.state === 'scheduled', fresh);
  const closed = replace(doc, { ...workout, state: 'moved', reason });
  return { doc: { ...closed, workouts: [...closed.workouts, copy], calls: [...calls, ...fresh] }, workout: copy };
}
