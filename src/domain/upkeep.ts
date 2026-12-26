import { isResting } from './calls';
import { keepDemoToday } from './demo';
import type { Ctx } from './ctx';
import { LIMITS } from './limits';
import { fillPlan } from './plan';
import { shorten } from './shorten';
import { applyNextTargets } from './targets';
import { addDays, addMinutes, addSeconds, localDate, localTime } from './time';
import type { Call, LogEntry, SetResult, UserDoc, Workout } from './types';

/** A workout started yesterday evening stays open until this local time, so midnight does not end it. */
const LATE_SESSION_ENDS = '03:00';

/**
 * Brings a document up to date with the clock. Runs before every rule and every read. Returns the same
 * object when there is nothing to do, so that nothing is saved.
 */
export function normalise(doc: UserDoc, ctx: Ctx, { retry }: { retry: boolean }): UserDoc {
  return shorten(fillPlan(tidyCalls(closePastWorkouts(keepDemoToday(doc, ctx.now), ctx), ctx, retry), ctx), ctx.now);
}

function closePastWorkouts(doc: UserDoc, ctx: Ctx): UserDoc {
  if (!doc.profile) return doc;
  const today = localDate(ctx.now, doc.profile.timeZone);
  const isLateNight = localTime(ctx.now, doc.profile.timeZone) < LATE_SESSION_ENDS;
  let next = doc;
  for (const workout of doc.workouts) {
    const active = workout.state === 'planned' || workout.state === 'confirmed' || workout.state === 'in_progress';
    if (!active || workout.date >= today) continue;
    if (isLateNight && workout.state === 'in_progress' && workout.date === addDays(today, -1)) continue;
    const sets = doc.sets.filter((set) => set.workoutId === workout.id);
    const closed = closeWorkout(workout, sets, ctx);
    next = { ...next, workouts: next.workouts.map((item) => item.id === workout.id ? closed : item) };
    if (closed.state === 'done') next = applyNextTargets(next, workout.id);
  }
  return next;
}

function closeWorkout(workout: Workout, sets: SetResult[], ctx: Ctx): Workout {
  if (sets.length === 0) return { ...workout, state: 'skipped', reason: 'day_passed' };
  const doneAt = sets.map((set) => set.endedAt).reduce((last, at) => at > last ? at : last);
  return { ...workout, state: 'done', doneAt, log: { entries: entriesFrom(sets), source: 'sets', confirmedAt: ctx.now } };
}

function entriesFrom(sets: SetResult[]): LogEntry[] {
  const entries: LogEntry[] = [];
  for (const { exerciseId, variant, reps, holdSeconds, weightKg } of sets) {
    let entry = entries.find((item) => item.exerciseId === exerciseId && item.variant === variant);
    if (!entry) {
      entry = { exerciseId, ...(variant && { variant }), sets: [] };
      entries.push(entry);
    }
    entry.sets.push({
      ...(reps !== undefined && { reps }), ...(holdSeconds !== undefined && { holdSeconds }),
      ...(weightKg !== undefined && { weightKg }),
    });
  }
  return entries;
}

function tidyCalls(doc: UserDoc, ctx: Ctx, retry: boolean): UserDoc {
  const added: Call[] = [];
  const updated = doc.calls.map((call): Call => {
    const workout = doc.workouts.find((item) => item.id === call.workoutId);
    const unwanted = !!workout && !mayStillRing(call, workout);

    if (call.state === 'ringing' && addSeconds(call.ringingAt ?? call.dueAt, LIMITS.ringSeconds) <= ctx.now) {
      // Nobody wants the second try hours later, when the first one is only looked at then.
      const isRecent = addMinutes(call.ringingAt ?? call.dueAt, LIMITS.lateRingMinutes) >= ctx.now;
      if (retry && isRecent && !isResting(doc, ctx.now) && call.attempt === 1 && call.kind !== 'reminder' && !unwanted) {
        added.push({
          id: ctx.newId(), workoutId: call.workoutId, kind: call.kind, state: 'scheduled', attempt: 2, origin: 'retry',
          dueAt: addMinutes(ctx.now, LIMITS.retryAfterMinutes), events: [],
        });
      }
      return { ...call, state: 'missed' };
    }
    if (call.state === 'scheduled' && addMinutes(call.dueAt, LIMITS.lateRingMinutes) < ctx.now) return { ...call, state: 'missed' };
    if (call.state === 'in_call' && call.answeredAt && addMinutes(call.answeredAt, LIMITS.callStaleMinutes) < ctx.now) {
      return { ...call, state: 'failed', endedBy: 'timeout', endedAt: ctx.now };
    }
    // A call in progress is left alone: the user may have just moved or skipped the workout in it.
    if ((call.state === 'scheduled' || call.state === 'ringing') && unwanted) return { ...call, state: 'cancelled' };
    return call;
  });
  const changed = updated.some((call, index) => call !== doc.calls[index]);
  return changed ? { ...doc, calls: [...updated, ...added] } : doc;
}

/** The second call belongs to a done workout, or to a skipped one when the user asked for it. */
function mayStillRing(call: Call, workout: Workout): boolean {
  if (workout.state === 'done') return call.kind === 'post_workout';
  if (workout.state === 'skipped') return call.kind === 'post_workout' && call.origin !== 'plan';
  return workout.state !== 'moved';
}
