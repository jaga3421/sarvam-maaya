import type { Ctx } from './ctx';
import { DomainError } from './errors';
import { FAULT_ORDER, FAULTS } from './library/faults';
import { LIMITS } from './limits';
import { assertRested } from './rest';
import { assertDayHasCome, assertMistakeTransition, assertWorkoutTransition } from './transitions';
import type { FaultCode, Id, Mistake, MistakeState, SetResult, UserDoc, Workout } from './types';

/**
 * Saves a set and updates the mistakes it says something about. The same set twice counts once.
 * Faulty reps are counted here from `perRep`; the number that was sent is not used.
 */
export function recordSet(doc: UserDoc, ctx: Ctx, sent: SetResult): UserDoc {
  if (doc.sets.some((other) => other.id === sent.id)) return doc;
  const workout = doc.workouts.find((item) => item.id === sent.workoutId);
  if (!workout) throw new DomainError('NOT_FOUND');
  if (workout.state !== 'in_progress') assertWorkoutTransition(workout.state, 'in_progress');
  assertDayHasCome(doc, workout, ctx.now);
  if (workout.state !== 'in_progress') assertRested(doc, ctx.now, ctx.now);

  const set: SetResult = { ...sent, faultyReps: countFaults(sent) };
  const next: UserDoc = {
    ...doc,
    sets: [...doc.sets, set],
    workouts: workout.state === 'in_progress' ? doc.workouts
      : doc.workouts.map((item) => item === workout ? { ...item, state: 'in_progress' } : item),
  };
  return isChecked(set) ? { ...next, mistakes: updateMistakes(next, ctx, set) } : next;
}

/** Takes back a typed set of an open workout. Anything else stays, and a set that is not there is no error. */
export function removeSet(doc: UserDoc, { workoutId, setId }: { workoutId: Id; setId: Id }): UserDoc {
  const workout = doc.workouts.find((item) => item.id === workoutId);
  if (!workout) throw new DomainError('NOT_FOUND');
  if (workout.state !== 'in_progress') return doc;
  const sets = doc.sets.filter((set) => set.id !== setId || set.workoutId !== workoutId || set.source !== 'typed');
  return sets.length === doc.sets.length ? doc : { ...doc, sets };
}

const isChecked = (set: SetResult): boolean => set.source === 'camera' || set.source === 'simulated';

function countFaults(set: SetResult): Partial<Record<FaultCode, number>> {
  const counts: Partial<Record<FaultCode, number>> = {};
  for (const rep of set.perRep) {
    for (const fault of new Set(rep.faults)) counts[fault] = (counts[fault] ?? 0) + 1;
  }
  return counts;
}

/** Every checked set of one exercise in one workout, added up. For holds, `reps` are seconds. */
export function sessionOf(
  sets: readonly SetResult[], workoutId: Id, exerciseId: string,
): { reps: number; faulty: (fault: FaultCode) => number } {
  const session = sets.filter((set) => set.workoutId === workoutId && set.exerciseId === exerciseId && isChecked(set));
  return {
    reps: session.reduce((sum, set) => sum + (set.reps ?? set.holdSeconds ?? 0), 0),
    faulty: (fault) => session.reduce((sum, set) => sum + (set.faultyReps[fault] ?? 0), 0),
  };
}

const isCurrent = (mistake: Mistake): boolean => mistake.state === 'open' || mistake.state === 'improving';

function updateMistakes(doc: UserDoc, ctx: Ctx, set: SetResult): Mistake[] {
  const { workoutId, exerciseId, endedAt } = set;
  const { reps, faulty } = sessionOf(doc.sets, workoutId, exerciseId);
  if (reps < LIMITS.minSessionReps) return doc.mistakes;
  const rateOf = (fault: FaultCode) => faulty(fault) / reps;

  const updated = doc.mistakes.map((mistake): Mistake => {
    if (mistake.exerciseId !== exerciseId || !isCurrent(mistake)) return mistake;
    const rate = rateOf(mistake.fault);
    if (mistake.openedInWorkoutId === workoutId) {
      return { ...mistake, baselineRate: rate, latestRate: rate, lastSeenAt: endedAt };
    }
    const baselineRate = mistake.latestWorkoutId === workoutId ? mistake.baselineRate : mistake.latestRate;
    const state: MistakeState = rate === 0 ? 'fixed' : rate < baselineRate ? 'improving' : 'open';
    assertMistakeTransition(mistake.state, state);
    return { ...mistake, state, baselineRate, latestRate: rate, latestWorkoutId: workoutId, lastSeenAt: endedAt };
  });

  const [top] = FAULT_ORDER.filter((fault) => FAULTS[fault].exerciseId === exerciseId)
    .sort((a, b) => faulty(b) - faulty(a));   // the sort is stable, so a tie keeps the listed order
  if (!top || faulty(top) < LIMITS.minFaultyRepsToOpen) return updated;
  const existing = updated.find((mistake) => mistake.exerciseId === exerciseId && mistake.fault === top);
  if (existing && isCurrent(existing)) return updated;

  assertMistakeTransition(existing?.state ?? 'none', 'open');
  const opened = {
    state: 'open' as const, lastSeenAt: endedAt, baselineRate: rateOf(top), latestRate: rateOf(top),
    openedInWorkoutId: workoutId, latestWorkoutId: workoutId,
  };
  return existing
    ? updated.map((mistake) => mistake === existing ? { ...mistake, ...opened } : mistake)
    : [...updated, { id: ctx.newId(), exerciseId, fault: top, firstSeenAt: endedAt, timesRaised: 0, ...opened }];
}

/** Newest first, then the more frequent, then the more important. */
export function byUrgency(a: Mistake, b: Mistake): number {
  return b.lastSeenAt.localeCompare(a.lastSeenAt) || b.latestRate - a.latestRate
    || FAULT_ORDER.indexOf(a.fault) - FAULT_ORDER.indexOf(b.fault);
}

/** The one mistake a set of these moves may raise. */
export function currentMistake(doc: UserDoc, exerciseIds: readonly string[]): Mistake | undefined {
  return doc.mistakes.filter((mistake) => isCurrent(mistake) && exerciseIds.includes(mistake.exerciseId)).sort(byUrgency)[0];
}

/**
 * What the camera has seen in this very workout: something to work on, or else something that was fixed. Sets that were
 * only told say nothing about form, and what an older workout showed is not about this one.
 */
export function seenIn(doc: UserDoc, workoutId: Id, exerciseIds: readonly string[]): Mistake | undefined {
  const seen = doc.mistakes.filter((mistake) => mistake.latestWorkoutId === workoutId && exerciseIds.includes(mistake.exerciseId)).sort(byUrgency);
  return seen.find(isCurrent) ?? seen[0];
}

/** The one mistake to show as "Last time" before this workout. Not when the move was done again since, without the camera. */
export function seenLastTime(doc: UserDoc, workout: Workout): Mistake | undefined {
  const mistake = currentMistake(doc, workout.items.map((item) => item.exerciseId));
  if (!mistake || mistake.latestWorkoutId === workout.id) return mistake;
  const last = latestOf(doc.workouts.filter((item) => item.id !== workout.id && item.startAt < workout.startAt
    && (item.log?.entries ?? item.items).some(({ exerciseId }) => exerciseId === mistake.exerciseId)));
  return mistake.latestWorkoutId === last?.id ? mistake : undefined;
}

/** The latest workout that was trained. */
export const latestOf = (workouts: readonly Workout[]): Workout | undefined => workouts
  .filter((workout) => workout.state === 'done' || workout.state === 'in_progress')
  .sort((a, b) => b.startAt.localeCompare(a.startAt))[0];
