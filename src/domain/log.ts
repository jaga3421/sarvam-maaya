import { isResting } from './calls';
import type { Ctx } from './ctx';
import { DomainError } from './errors';
import { applyNextTargets } from './targets';
import { addDays, localDate } from './time';
import { assertDayHasCome, assertWorkoutTransition } from './transitions';
import type { Call, Id, Instant, UserDoc, Workout, WorkoutLog } from './types';

const todayOf = (doc: UserDoc, now: Instant): string => localDate(now, doc.profile?.timeZone ?? 'UTC');

/**
 * A workout of yesterday that the day closed before anyone confirmed it: from the sets that had arrived, or as
 * skipped because none had, which can be for want of a connection.
 */
export const waitsForConfirm = (doc: UserDoc, { date, state, log, reason }: Workout, now: Instant): boolean =>
  date === addDays(todayOf(doc, now), -1)
  && ((state === 'done' && log?.source === 'sets') || (state === 'skipped' && reason === 'day_passed'));

/** The report of a pain can close a planned workout just before its log arrives. What was done still counts that day. */
const isClosedForPain = (doc: UserDoc, { date, state, reason }: Workout, now: Instant): boolean =>
  state === 'skipped' && reason === 'pain' && date === todayOf(doc, now);

/** Throws when the workout cannot be logged now. */
export function assertCanLog(doc: UserDoc, workout: Workout, now: Instant): void {
  if (waitsForConfirm(doc, workout, now) || isClosedForPain(doc, workout, now)) return;
  assertWorkoutTransition(workout.state, 'done');
  assertDayHasCome(doc, workout, now);
}

/**
 * Saves what the user confirmed: the workout is done, later targets follow, and the second call is due now.
 * A workout that is already done stays as it is. `postCallId` is the call to ring, if there is one. A workout that a
 * pain report closed today only gets its sets: it keeps that reason, nobody rings and no target follows. Nobody rings
 * for a workout of yesterday either.
 */
export function confirmLog(
  doc: UserDoc, ctx: Ctx, { workoutId, log }: { workoutId: Id; log: Omit<WorkoutLog, 'confirmedAt'> },
): { doc: UserDoc; result: { postCallId: Id | null } } {
  const workout = doc.workouts.find((item) => item.id === workoutId);
  if (!workout) throw new DomainError('NOT_FOUND');
  const secondCalls = doc.calls.filter((call) => call.workoutId === workoutId && call.kind === 'post_workout');
  const waiting = secondCalls.find((call) => call.state === 'scheduled');
  const isLate = waitsForConfirm(doc, workout, ctx.now);
  if (workout.state === 'done' && !isLate) return { doc, result: { postCallId: waiting?.id ?? null } };
  assertCanLog(doc, workout, ctx.now);

  // The planned second call is already missed when someone logs late, so make one, unless it took place.
  const tookPlace = secondCalls.some((call) => ['ringing', 'in_call', 'completed'].includes(call.state));
  // During rest only a call the user asked for goes on.
  const mayRing = !isResting(doc, ctx.now) || waiting?.origin === 'manual';
  let due: Call | undefined;
  if (doc.consents.calls?.granted && !tookPlace && mayRing && !isLate && !isClosedForPain(doc, workout, ctx.now)) {
    due = waiting ? { ...waiting, dueAt: ctx.now } : {
      id: ctx.newId(), workoutId, kind: 'post_workout', dueAt: ctx.now, state: 'scheduled', attempt: 1, origin: 'plan', events: [],
    };
  }
  const calls = doc.calls.map((call): Call => {
    if (call.workoutId !== workoutId) return call;
    if (call.id === due?.id) return due;
    const unwanted = call.state === 'scheduled' || (call.state === 'ringing' && call.kind !== 'post_workout');
    return unwanted ? { ...call, state: 'cancelled' } : call;
  });
  if (due && !waiting) calls.push(due);
  const logged: Workout = {
    ...workout, state: 'done', doneAt: isLate ? workout.doneAt ?? workout.startAt : ctx.now, log: { ...log, confirmedAt: ctx.now },
  };
  if (isLate) delete logged.reason;
  const workouts = doc.workouts.map((item) => (item === workout ? logged : item));
  return { doc: applyNextTargets({ ...doc, workouts, calls }, workoutId), result: { postCallId: due?.id ?? null } };
}
