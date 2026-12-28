import { cancelCalls, isResting } from './calls';
import type { Ctx } from './ctx';
import { DomainError } from './errors';
import { addMinutes, localDate, sayWhen } from './time';
import type { Instant, Profile, UserDoc, Workout } from './types';

// The day of rest after an urgent report, section 7.10.

const REST_MINUTES = 24 * 60;
/** A report can wait in the browser for a connection, but not for longer than this. */
const LATEST_MINUTES = 48 * 60;

/** When it was reported. The time comes from the person's device, so it is never in the future and never long ago. */
export function reportedAt(at: Instant | undefined, now: Instant): Instant {
  if (!at || at > now) return now;
  const earliest = addMinutes(now, -LATEST_MINUTES);
  return at < earliest ? earliest : at;
}

/** Keeps whether the workout had begun, because its state no longer says so. See `stoppedEarly`. */
export const closeForPain = (workout: Workout, at: Instant): Workout =>
  ({ ...workout, state: 'skipped', reason: 'pain', ...(workout.state === 'in_progress' && { doneAt: at }) });

/**
 * Closes what is under way, on the day of the report or in the 24 hours after it, and cancels every call that waits
 * or rings in that time. A report that arrives after those 24 hours closes nothing, and a longer rest stays.
 */
export function startRest(doc: UserDoc, ctx: Ctx, { timeZone }: Pick<Profile, 'timeZone'>, at?: Instant): UserDoc {
  const from = reportedAt(at, ctx.now);
  const day = localDate(from, timeZone);
  const end = addMinutes(from, REST_MINUTES);
  if (end <= ctx.now) return doc;
  const restUntil = doc.restUntil && doc.restUntil > end ? doc.restUntil : end;
  const closed = new Set(doc.workouts
    .filter((workout) => workout.state === 'in_progress'
      || (['planned', 'confirmed'].includes(workout.state) && (workout.date === day || workout.startAt < restUntil)))
    .map((workout) => workout.id));
  const hurt = markDone(doc, (workout) => workout.date === day);
  return {
    ...hurt, restUntil,
    workouts: hurt.workouts.map((workout) =>
      closed.has(workout.id) ? closeForPain(workout, from) : workout),
    calls: hurt.calls.map((call) => (call.state === 'scheduled' || call.state === 'ringing')
      && (call.dueAt < restUntil || closed.has(call.workoutId)) ? { ...call, state: 'cancelled' } : call),
  };
}

/**
 * Marks done workouts that a pain report would have closed, had it arrived before their log. Then it does not matter
 * which of the two came first: no second call, and no target from it.
 */
export function markDone(doc: UserDoc, isMeant: (workout: Workout) => boolean): UserDoc {
  const ids = doc.workouts.filter((workout) => workout.state === 'done' && workout.reason !== 'pain' && isMeant(workout)).map(({ id }) => id);
  if (ids.length === 0) return doc;
  return {
    ...doc,
    workouts: doc.workouts.map((workout) => (ids.includes(workout.id) ? { ...workout, reason: 'pain' } : workout)),
    calls: ids.reduce(cancelCalls, doc.calls),
  };
}

/** Throws RESTING when `at` is inside the rest. No workout may be started then, or moved to such a time. */
export function assertRested(doc: UserDoc, now: Instant, at: Instant): void {
  if (!isResting(doc, now) || !isResting(doc, at)) return;
  throw new DomainError('RESTING', { until: sayWhen(doc.restUntil!, now, doc.profile?.timeZone ?? 'UTC') });
}

/** Every planned move has all its sets in the log, and nothing else is in there. */
export const isAllDone = ({ items, log }: Workout): boolean => items.length > 0 && log?.entries.length === items.length
  && items.every((item) => log.entries.some((entry) => entry.exerciseId === item.exerciseId && entry.sets.length >= item.sets));

/**
 * Whether pain ended this workout. Nobody may be praised for it, or told that it was finished. A workout that was done in
 * full on the day of a report did not end there. When it is not certain, it counts as ended.
 */
export function endedForPain(doc: UserDoc, workout: Workout): boolean {
  const { state, reason, date, id } = workout;
  if (state === 'done' && reason === 'pain') return true;
  if (state !== 'done' && !(state === 'skipped' && reason === 'pain')) return false;
  const zone = doc.profile?.timeZone ?? 'UTC';
  const wasReported = (doc.profile?.injuries ?? []).some((injury) => injury.source !== 'setup' && injury.since === date)
    // A second report about the same place leaves no new injury, but the rest began then.
    || (doc.restUntil !== undefined && localDate(addMinutes(doc.restUntil, -REST_MINUTES), zone) === date);
  // The rest also closes workouts that never began. Those are not what happened last.
  if (state === 'skipped') return wasReported || doc.sets.some((set) => set.workoutId === id);
  return wasReported && !isAllDone(workout);
}

/**
 * Whether the person had begun this workout and pain ended it. Only then may a page say that they stopped early: a report
 * also closes a workout that nobody had started.
 */
export const stoppedEarly = (doc: UserDoc, workout: Workout): boolean => endedForPain(doc, workout)
  && (workout.state === 'done' || workout.doneAt !== undefined || doc.sets.some((set) => set.workoutId === workout.id));
