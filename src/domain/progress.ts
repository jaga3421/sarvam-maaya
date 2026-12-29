import { EXERCISES } from './library/exercises';
import { FAULTS } from './library/faults';
import { byUrgency, latestOf, sessionOf } from './mistakes';
import { capitalise } from './text';
import { addDays, localDate, weekday, weekStart } from './time';
import type { Instant, LocalDate, Mistake, MistakeState, Profile, UserDoc, Workout } from './types';

/** `stopped`: it had begun and pain ended it, with or without a log, so nothing praises it. */
export type DayMark = 'done' | 'stopped' | 'skipped' | 'planned' | 'rest' | 'none';

/** Closed for a rest day or an injury: the person did not choose to skip. */
export const notTheirChoice = (workout: Workout): boolean => workout.reason === 'no_slot' || workout.reason === 'pain';

/** Workouts done in a row, up to now and at best. */
export function streak(workouts: readonly Workout[]): { current: number; best: number } {
  const counted = workouts
    .filter((workout) => workout.state === 'done' || (workout.state === 'skipped' && !notTheirChoice(workout)))
    .sort((a, b) => (a.startAt < b.startAt ? -1 : 1));
  let current = 0;
  let best = 0;
  for (const workout of counted) {
    current = workout.state === 'done' ? current + 1 : 0;
    best = Math.max(best, current);
  }
  return { current, best };
}

/** Workouts a week, as saved. Never more than the days that are no rest days. */
export const goalOf = ({ weeklyGoal, restDays }: Pick<Profile, 'weeklyGoal' | 'restDays'>): number => Math.min(weeklyGoal, Math.max(1, 7 - restDays.length));

/** This week, Monday to Sunday, in the user's zone. */
export function weekOf(
  workouts: readonly Workout[], profile: Profile, now: Instant, isStopped: (workout: Workout) => boolean = () => false,
): { done: number; goal: number; days: { date: LocalDate; mark: DayMark }[] } {
  const monday = weekStart(localDate(now, profile.timeZone));
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  return {
    done: workouts.filter((workout) => workout.state === 'done' && days.includes(workout.date)).length,
    goal: goalOf(profile),
    days: days.map((date) => ({ date, mark: markOn(workouts, profile, date, isStopped) })),
  };
}

/** The last seven days. Today is the last one. A day before the first workout has no mark, not even as a rest day. */
export function lastDays(
  workouts: readonly Workout[], profile: Profile, now: Instant, isStopped: (workout: Workout) => boolean = () => false,
): { date: LocalDate; mark: DayMark }[] {
  const today = localDate(now, profile.timeZone);
  const first = workouts.reduce((date, workout) => (workout.date < date ? workout.date : date), today);
  return Array.from({ length: 7 }, (_, index) => addDays(today, index - 6))
    .map((date) => ({ date, mark: date < first ? 'none' : markOn(workouts, profile, date, isStopped) }));
}

/** The days before the last seven, oldest first: from the start of last month, and never before the first workout. */
export function pastDays(
  workouts: readonly Workout[], profile: Profile, now: Instant, isStopped: (workout: Workout) => boolean = () => false,
): { date: LocalDate; mark: DayMark }[] {
  const today = localDate(now, profile.timeZone);
  const lastMonth = `${addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7)}-01`;
  const first = workouts.reduce((date, workout) => (workout.date < date ? workout.date : date), today);
  const days: { date: LocalDate; mark: DayMark }[] = [];
  for (let date = first > lastMonth ? first : lastMonth; date < addDays(today, -6); date = addDays(date, 1)) {
    days.push({ date, mark: markOn(workouts, profile, date, isStopped) });
  }
  return days;
}

/** The mark of one day, also of one to come. */
export const markOn = (
  workouts: readonly Workout[], profile: Profile, date: LocalDate, isStopped: (workout: Workout) => boolean = () => false,
): DayMark => markFor(workouts.filter((workout) => workout.date === date), date, profile, isStopped);

function markFor(onDay: Workout[], date: LocalDate, profile: Profile, isStopped: (workout: Workout) => boolean): DayMark {
  const done = onDay.filter((workout) => workout.state === 'done');
  if (done.length > 0) return done.some(isStopped) ? 'stopped' : 'done';
  if (onDay.some((workout) => ['planned', 'confirmed', 'in_progress'].includes(workout.state))) return 'planned';
  if (onDay.some((workout) => workout.state === 'skipped' && isStopped(workout))) return 'stopped';
  if (onDay.some((workout) => workout.state === 'skipped' && !notTheirChoice(workout))) return 'skipped';
  return profile.restDays.includes(weekday(date)) ? 'rest' : 'none';
}

/** What a mistake is about, such as "push-up depth". */
export function mistakeTopic({ exerciseId, fault }: Mistake): string {
  const name = EXERCISES.find((exercise) => exercise.id === exerciseId)?.name ?? exerciseId;
  return `${name[0].toLowerCase()}${name.slice(1)} ${FAULTS[fault].label}`;
}

/** The one line about form on the home page. Only about the latest workout, and only when the camera has counted in it. */
export function insight(doc: UserDoc): { text: string; trend: MistakeState | 'none' } {
  const latest = latestOf(doc.workouts);
  const [mistake] = doc.mistakes.filter(({ latestWorkoutId }) => latestWorkoutId === latest?.id).sort(byUrgency);
  if (!mistake) {
    const text = doc.profile?.experience === 'regular'
      ? 'Log a workout and your progress shows up here.'
      : 'Your form notes show up here.';
    return { text, trend: 'none' };
  }
  return { text: noteFor(mistake, doc), trend: mistake.state };
}

function noteFor(mistake: Mistake, doc: UserDoc): string {
  const topic = mistakeTopic(mistake);
  if (mistake.state === 'improving') return `Your ${topic} is improving.`;
  if (mistake.state === 'fixed') return `${capitalise(topic)} looks good now.`;
  const { reps, faulty } = sessionOf(doc.sets, mistake.latestWorkoutId, mistake.exerciseId);
  return `Work on ${topic}: ${faulty(mistake.fault)} of ${reps} reps last time.`;
}
