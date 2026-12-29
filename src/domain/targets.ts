import type { Exercise } from './library/types';
import { EXERCISES } from './library/exercises';
import type { Felt, Id, LoggedSet, PlannedMove, PushUpVariant, UserDoc, Workout } from './types';

type Step = Pick<Exercise, 'step' | 'min' | 'max'>;

/**
 * The next reps or seconds per set. `achieved` has one amount for each set done. The person's own plan can ask for more
 * or less than our limits. Then "easy" never makes it less, and "hard" never more.
 */
export function nextAmount(
  move: Step, planned: { sets: number; amount: number }, achieved: number[], felt?: Felt,
): number {
  const { sets, amount } = planned;
  const total = achieved.reduce((sum, value) => sum + value, 0);
  if (felt === 'hard' || total * 5 < sets * amount * 4) return Math.min(amount, Math.max(move.min, amount - move.step));
  const reachedAll = achieved.length >= sets && achieved.slice(0, sets).every((value) => value >= amount);
  if (reachedAll && felt === 'easy') return Math.max(amount, Math.min(move.max, amount + move.step));
  return amount;
}

const amountOf = (item: PlannedMove | LoggedSet): number => item.reps ?? item.holdSeconds ?? 0;

/** The workouts of the own plan as it is now. Only their logs change its numbers, so at first it asks for what the paper says. */
export const ofOwnPlan = ({ ownPlan, workouts }: Pick<UserDoc, 'ownPlan' | 'workouts'>): Workout[] =>
  ownPlan ? workouts.filter(({ ownDay, date }) => ownDay !== undefined && date >= ownPlan.since) : [];

/** The target that follows from the newest log of this move and variant, or undefined if it was never logged. */
export function targetFromLogs(
  workouts: readonly Workout[], move: Exercise, variant?: PushUpVariant,
): { sets: number; amount: number; weightKg?: number } | undefined {
  const same = (item: { exerciseId: string; variant?: PushUpVariant }) =>
    item.exerciseId === move.id && item.variant === variant;
  let last: { startAt: string; sets: number; amount: number; weightKg?: number } | undefined;
  for (const { state, reason, log, items, startAt } of workouts) {
    // What was done on the way to a pain says nothing about the next target.
    if (state !== 'done' || reason === 'pain' || !log || (last && startAt <= last.startAt)) continue;
    const planned = items.find(same);
    const entry = log.entries.find(same);
    if (!planned || !entry) continue;
    const target = { sets: planned.sets, amount: amountOf(planned) };
    // The weight that the person used last stays for the next time.
    const weightKg = move.type === 'resistance' ? entry.sets.findLast((set) => set.weightKg)?.weightKg : undefined;
    last = { startAt, sets: target.sets, amount: nextAmount(move, target, entry.sets.map(amountOf), log.felt), ...(weightKg !== undefined && { weightKg }) };
  }
  if (!last) return undefined;
  const { startAt: _, ...target } = last;
  return target;
}

/**
 * Carries a confirmed log into every later planned or confirmed workout. Run it again when `felt` is added
 * to the log. It reads the newest log of each move, so late news about an old workout never undoes a newer one.
 * A workout of the own plan only follows the logs of that plan.
 */
export function applyNextTargets(doc: UserDoc, workoutId: Id): UserDoc {
  const source = doc.workouts.find((workout) => workout.id === workoutId);
  if (!source?.log) return doc;
  const logged = source.log.entries;

  const own = ofOwnPlan(doc);

  const update = (item: PlannedMove, logs: readonly Workout[]): PlannedMove => {
    if (!logged.some((entry) => entry.exerciseId === item.exerciseId && entry.variant === item.variant)) return item;
    const move = EXERCISES.find((exercise) => exercise.id === item.exerciseId);
    const target = move && targetFromLogs(logs, move, item.variant);
    if (!target) return item;
    const { amount, weightKg } = target;
    return { ...item, ...(move.measure === 'hold' ? { holdSeconds: amount } : { reps: amount }), ...(weightKg !== undefined && { weightKg }) };
  };
  return {
    ...doc,
    workouts: doc.workouts.map((workout) =>
      (workout.state === 'planned' || workout.state === 'confirmed') && workout.startAt > source.startAt
        ? { ...workout, items: workout.items.map((item) => update(item, workout.ownDay === undefined ? doc.workouts : own)) }
        : workout),
  };
}
