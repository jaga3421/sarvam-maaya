import { describe, expect, it } from 'vitest';
import { applyNextTargets, nextAmount } from '@/domain/targets';
import { fillPlan, pickMoves } from '@/domain/plan';
import type { Felt, UserDoc, Workout } from '@/domain/types';
import { ctxAt, docOf, profileOf } from './build';

const PUSH_UP = { step: 2, min: 4, max: 20 };

describe('nextAmount', () => {
  it.each<[number, number[], Felt | undefined, number]>([
    [10, [10, 10], 'easy', 12],
    [10, [10, 10], 'right', 10],
    [10, [10, 10], undefined, 10],
    [10, [10, 6], 'right', 10],
    [10, [10, 5], 'right', 8],
    [10, [10, 10], 'hard', 8],
    [10, [10], 'easy', 8],
    [20, [20, 20], 'easy', 20],
  ])('2x%i, did %j, felt %s: next %i', (amount, achieved, felt, next) => {
    expect(nextAmount(PUSH_UP, { sets: 2, amount }, achieved, felt)).toBe(next);
  });
  it('does not go below the minimum', () => {
    expect(nextAmount(PUSH_UP, { sets: 2, amount: 4 }, [0, 0], 'hard')).toBe(4);
  });
  it('needs every planned set to reach the amount before going up', () => {
    expect(nextAmount(PUSH_UP, { sets: 2, amount: 10 }, [12, 9], 'easy')).toBe(10);
  });
});

/** A done calisthenics workout with 2x10 knee push-ups and 2x15 s plank planned, and only those logged. */
function done(date: string, pushUps: number[], felt?: Felt): Workout {
  const startAt = `${date}T13:30:00.000Z`;
  return {
    id: `done-${date}`, date, startAt, state: 'done', type: 'calisthenics', virtualPt: true, createdAt: startAt,
    items: [
      { exerciseId: 'push_up', variant: 'knee', sets: 2, reps: 10, eachSide: false },
      { exerciseId: 'plank', sets: 2, holdSeconds: 15, eachSide: false },
    ],
    log: {
      entries: [
        { exerciseId: 'push_up', variant: 'knee', sets: pushUps.map((reps) => ({ reps })) },
        { exerciseId: 'plank', sets: [{ holdSeconds: 15 }, { holdSeconds: 15 }] },
      ],
      felt, source: 'typed', confirmedAt: startAt,
    },
  };
}
const amounts = (doc: UserDoc, id: string) => doc.workouts
  .filter((workout) => workout.state !== 'done')
  .flatMap((workout) => workout.items.filter((item) => item.exerciseId === id))
  .map((item) => item.reps ?? item.holdSeconds);

describe('applyNextTargets', () => {
  const plan = fillPlan(docOf(), ctxAt());
  const withLog = (...logs: Workout[]) => ({ ...plan, workouts: [...logs, ...plan.workouts] });

  it('changes every later workout with that move, and twice is the same as once', () => {
    const doc = withLog(done('2026-12-25', [10, 10], 'easy'));
    const once = applyNextTargets(doc, 'done-2026-12-25');
    expect(new Set(amounts(plan, 'push_up'))).toEqual(new Set([6]));
    expect(new Set(amounts(once, 'push_up'))).toEqual(new Set([12]));
    expect(new Set(amounts(once, 'plank'))).toEqual(new Set([20]));
    expect(amounts(once, 'squat')).toEqual(amounts(plan, 'squat'));
    expect(applyNextTargets(once, 'done-2026-12-25')).toEqual(once);
    expect(new Set(amounts(doc, 'push_up'))).toEqual(new Set([6]));   // the input is untouched
  });
  it('starts again from the planned target when felt arrives later', () => {
    const first = applyNextTargets(withLog(done('2026-12-25', [10, 10])), 'done-2026-12-25');
    expect(new Set(amounts(first, 'push_up'))).toEqual(new Set([10]));
    const felt = { ...first, workouts: first.workouts.map((workout) =>
      workout.log ? { ...workout, log: { ...workout.log, felt: 'hard' as const } } : workout) };
    expect(new Set(amounts(applyNextTargets(felt, 'done-2026-12-25'), 'push_up'))).toEqual(new Set([8]));
  });
  it('lets the newest log win over late news about an older one', () => {
    const doc = withLog(done('2026-12-24', [10, 10], 'hard'), done('2026-12-25', [10, 10], 'easy'));
    expect(new Set(amounts(applyNextTargets(doc, 'done-2026-12-24'), 'push_up'))).toEqual(new Set([12]));
  });
  it('leaves another variant and closed workouts alone', () => {
    const doc = withLog(done('2026-12-25', [10, 10], 'easy'));
    const other = { ...doc, workouts: doc.workouts.map((workout): Workout => workout.log ? workout : {
      ...workout, items: workout.items.map((item) => item.variant ? { ...item, variant: 'full' } : item) }) };
    expect(applyNextTargets(other, 'done-2026-12-25').workouts.flatMap((w) => w.items).filter((i) => i.variant === 'full')
      .every((item) => item.reps === 6)).toBe(true);
  });
});

it('new plans start from the last log, or from the base for a variant never logged', () => {
  const logs = [done('2026-12-25', [10, 10], 'easy'), done('2026-12-23', [10, 5], 'right')];
  const [pushUp] = pickMoves(profileOf(), 'calisthenics', logs);
  expect(pushUp).toMatchObject({ variant: 'knee', sets: 2, reps: 12 });
  const [full] = pickMoves(profileOf({ experience: 'regular' }), 'calisthenics', logs);
  expect(full).toMatchObject({ variant: 'full', sets: 3, reps: 10 });
});

it('the weight that was used last is there next time, in planned workouts and in new ones', () => {
  const profile = profileOf({ equipment: ['dumbbells'], loadKg: 5 });
  const curl = (weightKg?: number) => ({ exerciseId: 'curl', sets: 2, reps: 10, eachSide: false, ...(weightKg !== undefined && { weightKg }) });
  const old: Workout = { ...done('2026-12-25', []), type: 'resistance', items: [curl(5)], log: {
    entries: [{ exerciseId: 'curl', sets: [{ reps: 10, weightKg: 6 }, { reps: 10, weightKg: 7.5 }] }], source: 'typed', confirmedAt: '2026-12-25T14:00:00.000Z' } };
  const later: Workout = { ...old, id: 'later', date: '2026-12-28', startAt: '2026-12-28T13:30:00.000Z', state: 'planned', items: [curl(5)], log: undefined };
  expect(applyNextTargets({ ...docOf(profile), workouts: [old, later] }, old.id).workouts[1]!.items[0]).toMatchObject({ weightKg: 7.5 });
  const weights = (logs: Workout[]) => pickMoves(profile, 'resistance', logs).find(({ exerciseId }) => exerciseId === 'curl')?.weightKg;
  expect([weights([]), weights([old])]).toEqual([5, 7.5]);
});
