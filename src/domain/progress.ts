import { EXERCISES } from './library/exercises';
import { FAULTS } from './library/faults';
import { addDays, localDate, weekday, weekStart } from './time';
import type { Instant, LocalDate, Mistake, MistakeState, Profile, UserDoc, Workout } from './types';

export type DayMark = 'done' | 'skipped' | 'planned' | 'rest' | 'none';

/** Closed for a rest day or an injury: the person did not choose to skip. */
const notTheirChoice = (workout: Workout): boolean => workout.reason === 'no_slot' || workout.reason === 'pain';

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

/** This week, Monday to Sunday, in the user's zone. */
export function weekOf(
  workouts: readonly Workout[], profile: Profile, now: Instant,
): { done: number; goal: number; days: { date: LocalDate; mark: DayMark }[] } {
  const monday = weekStart(localDate(now, profile.timeZone));
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  return {
    done: workouts.filter((workout) => workout.state === 'done' && days.includes(workout.date)).length,
    goal: profile.weeklyGoal,
    days: days.map((date) => ({ date, mark: markFor(workouts.filter((workout) => workout.date === date), date, profile) })),
  };
}

function markFor(onDay: Workout[], date: LocalDate, profile: Profile): DayMark {
  if (onDay.some((workout) => workout.state === 'done')) return 'done';
  if (onDay.some((workout) => ['planned', 'confirmed', 'in_progress'].includes(workout.state))) return 'planned';
  if (onDay.some((workout) => workout.state === 'skipped' && !notTheirChoice(workout))) return 'skipped';
  return profile.restDays.includes(weekday(date)) ? 'rest' : 'none';
}

/** The one line about form on the home page. */
export function insight(doc: UserDoc): { text: string; trend: MistakeState | 'none' } {
  const order = Object.keys(FAULTS);
  const [mistake] = [...doc.mistakes].sort((a, b) =>
    b.lastSeenAt.localeCompare(a.lastSeenAt) || b.latestRate - a.latestRate || order.indexOf(a.fault) - order.indexOf(b.fault));
  if (!mistake) {
    const text = doc.profile?.experience === 'regular'
      ? 'Log a workout and your progress shows up here.'
      : 'Do a set with form check and your first form note shows up here.';
    return { text, trend: 'none' };
  }
  const name = EXERCISES.find((exercise) => exercise.id === mistake.exerciseId)?.name ?? mistake.exerciseId;
  const about = `${name[0].toLowerCase()}${name.slice(1)} ${FAULTS[mistake.fault].label}`;
  return { text: noteFor(mistake, about, doc), trend: mistake.state };
}

function noteFor(mistake: Mistake, about: string, doc: UserDoc): string {
  if (mistake.state === 'improving') return `Your ${about} is improving.`;
  if (mistake.state === 'fixed') return `${about[0].toUpperCase()}${about.slice(1)} looks good now.`;
  const { faulty, total } = latestCount(mistake, doc);
  return `Work on ${about}: ${faulty} of ${total} reps last time.`;
}

/** Faulty and counted reps over every checked set of that move in the mistake's latest workout. */
function latestCount(mistake: Mistake, doc: UserDoc): { faulty: number; total: number } {
  const sets = doc.sets.filter((set) => set.workoutId === mistake.latestWorkoutId && set.exerciseId === mistake.exerciseId
    && (set.source === 'camera' || set.source === 'simulated'));
  return {
    faulty: sets.reduce((sum, set) => sum + (set.faultyReps[mistake.fault] ?? 0), 0),
    total: sets.reduce((sum, set) => sum + (set.reps ?? set.holdSeconds ?? 0), 0),
  };
}
