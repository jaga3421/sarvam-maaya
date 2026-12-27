import type { Ctx } from './ctx';
import { endedForPain } from './rest';
import { addDays, addMinutes, epochDay, isEvening, localDate, sayWhen, toInstant } from './time';
import { spokenName } from './library/names';
import type { Instant, UserDoc, Workout } from './types';

// The sample person for the short call after a workout. For them it is always the evening of the same day: today is done
// and has no numbers yet, and tomorrow is planned.

const DONE_FOR_MINUTES = 5;
const LASTED_MINUTES = 45;

export const isDemo = ({ persona, kind }: Pick<UserDoc, 'persona' | 'kind'>): boolean => kind === 'sample' && persona === 'after_abs_day';

/** Just now, and always on the calendar day of `now`: shortly after midnight the workout began at midnight. */
export function justDone(now: Instant, timeZone: string): Pick<Workout, 'date' | 'startAt' | 'doneAt'> {
  const date = localDate(now, timeZone);
  const midnight = toInstant(date, '00:00', timeZone);
  const notBefore = (at: Instant) => (at < midnight ? midnight : at);
  return { date, startAt: notBefore(addMinutes(now, -DONE_FOR_MINUTES - LASTED_MINUTES)), doneAt: notBefore(addMinutes(now, -DONE_FOR_MINUTES)) };
}

const lastDone = ({ workouts }: UserDoc): Workout | undefined =>
  workouts.filter(({ state }) => state === 'done').toSorted((a, b) => a.startAt.localeCompare(b.startAt)).at(-1);

/** After midnight every workout and every waiting call moves on with the calendar. Everybody else stays as they are. */
export function keepDemoToday(doc: UserDoc, now: Instant): UserDoc {
  const last = isDemo(doc) && doc.profile ? lastDone(doc) : undefined;
  if (!last || !doc.profile) return doc;
  const { timeZone } = doc.profile;
  const days = epochDay(localDate(now, timeZone)) - epochDay(last.date);
  if (days <= 0) return doc;
  const later = (at: Instant) => addMinutes(at, days * 24 * 60);
  return {
    ...doc,
    ...(doc.ownPlan && { ownPlan: { ...doc.ownPlan, since: addDays(doc.ownPlan.since, days) } }),
    workouts: doc.workouts.map((workout) => (workout === last ? { ...workout, ...justDone(now, timeZone) } : {
      ...workout, date: addDays(workout.date, days), startAt: later(workout.startAt), ...(workout.doneAt && { doneAt: later(workout.doneAt) }),
    })),
    calls: doc.calls.map((call) => (call.state === 'scheduled' && call.workoutId !== last.id ? { ...call, dueAt: later(call.dueAt) } : call)),
  };
}

/** Each ring is a new take, so the numbers of the one before are gone. */
export const newTake = (doc: UserDoc, workoutId: string): UserDoc => (isDemo(doc)
  ? { ...doc, workouts: doc.workouts.map((workout) => {
    if (workout.id !== workoutId || !workout.log) return workout;
    const { log: _, ...rest } = workout;
    return rest;
  }) } : doc);

/** Whether the call about this workout is the short one. After a pain the coach has other things to say. */
export const isShortCall = (doc: UserDoc, workout: Workout): boolean => isDemo(doc) && workout.state === 'done' && !endedForPain(doc, workout);

/** What the person calls this day in a plan of their own, such as "Push day". */
export const dayName = ({ ownPlan }: Pick<UserDoc, 'ownPlan'>, { ownDay }: Pick<Workout, 'ownDay'>): string | undefined =>
  (ownDay === undefined ? undefined : ownPlan?.days[ownDay]?.name);

/** Only for when the language model does not answer in time. For the sample person it is always evening. */
export const restWords = (doc: UserDoc, { now }: Pick<Ctx, 'now'>): string =>
  `Take it easy ${isDemo(doc) || isEvening(now, doc.profile?.timeZone ?? 'UTC') ? 'tonight' : 'today'}, and sleep at your usual time.`;

/** "Tomorrow is push day, starting with push-ups at 7:00 PM." Empty when nothing is planned. */
export function sayNext(doc: UserDoc, next: Workout | undefined, { now }: Pick<Ctx, 'now'>): string {
  if (!next || !doc.profile) return '';
  const [day = '', time = ''] = sayWhen(next.startAt, now, doc.profile.timeZone).split(' at ');
  const name = dayName(doc, next)?.toLowerCase() ?? 'your next workout';
  const [first] = next.items;
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} is ${name}, starting ${first ? `with ${spokenName(first.exerciseId, first.variant)} ` : ''}at ${time}.`;
}

/** The answer without a language model. */
export const shortAnswer = (doc: UserDoc, next: Workout | undefined, ctx: Pick<Ctx, 'now'>, rest = restWords(doc, ctx)): string =>
  `${rest} ${sayNext(doc, next, ctx)}`.trim();
