import { describe, expect, it } from 'vitest';
import { currentMistake, recordSet, seenIn, seenLastTime } from '@/domain/mistakes';
import type { FaultCode, Mistake, UserDoc, Workout } from '@/domain/types';
import { ctxAt, docOf, NOW, pushUps, profileOf, workoutOn } from './build';

const SHALLOW: FaultCode = 'pushup.shallow';
const HIPS: FaultCode = 'pushup.hips_sag';
const start = docOf(profileOf(), {
  workouts: ['w1', 'w2', 'w3', 'w4', 'w5'].map((id, i) => workoutOn(id, `2026-12-2${i + 1}`)) });
const add = (doc: UserDoc, ...args: Parameters<typeof pushUps>) => recordSet(doc, ctxAt(), pushUps(...args));

describe('recordSet', () => {
  it('follows the worked table', () => {
    const table: [string, number, number, Partial<Mistake>][] = [
      ['w1', 10, 3, { state: 'open', baselineRate: 0.3, latestRate: 0.3 }],
      ['w2', 10, 1, { state: 'improving', baselineRate: 0.3, latestRate: 0.1 }],
      ['w2', 10, 2, { state: 'improving', baselineRate: 0.3, latestRate: 0.15 }],
      ['w3', 8, 0, { state: 'fixed', baselineRate: 0.15, latestRate: 0 }],
      ['w4', 10, 1, { state: 'fixed' }],
      ['w5', 10, 4, { state: 'open', baselineRate: 0.4, latestRate: 0.4, openedInWorkoutId: 'w5' }],
    ];
    let doc = start;
    for (const [workoutId, reps, shallow, expected] of table) {
      doc = add(doc, workoutId, reps, { [SHALLOW]: shallow });
      expect(doc.mistakes).toHaveLength(1);
      expect(doc.mistakes[0]).toMatchObject(expected);
    }
  });
  it('counts the same set once', () => {
    const set = pushUps('w1', 10, { [SHALLOW]: 3 });
    const once = recordSet(start, ctxAt(), set);
    expect(once.workouts[0].state).toBe('in_progress');
    expect(recordSet(once, ctxAt(), set)).toBe(once);
  });
  it('counts faults itself and ignores the number sent', () => {
    const doc = add(start, 'w1', 10, { [SHALLOW]: 3 }, { faultyReps: { [HIPS]: 9 } });
    expect(doc.sets[0].faultyReps).toEqual({ [SHALLOW]: 3 });
  });
  it.each(['typed', 'voice'] as const)('saves a %s set without touching mistakes', (source) => {
    const open = add(start, 'w1', 10, { [SHALLOW]: 3 });
    const doc = add(open, 'w2', 10, { [SHALLOW]: 0 }, { source });
    expect(doc.sets).toHaveLength(2);
    expect(doc.mistakes).toBe(open.mistakes);
  });
  it('needs 5 reps, added up over the session, and 2 faulty ones', () => {
    const four = add(start, 'w1', 4, { [SHALLOW]: 4 });
    expect(four.mistakes).toEqual([]);
    expect(add(four, 'w1', 4, {}).mistakes[0]).toMatchObject({ latestRate: 0.5 });
    expect(add(start, 'w1', 10, { [SHALLOW]: 1 }).mistakes).toEqual([]);
  });
  it('opens the most frequent fault, and depth on a tie', () => {
    expect(add(start, 'w1', 10, { [SHALLOW]: 2, [HIPS]: 3 }).mistakes.map((item) => item.fault)).toEqual([HIPS]);
    expect(add(start, 'w1', 10, { [SHALLOW]: 3, [HIPS]: 3 }).mistakes.map((item) => item.fault)).toEqual([SHALLOW]);
  });
  it('goes back to open when it is no longer getting better', () => {
    const better = add(add(start, 'w1', 10, { [SHALLOW]: 3 }), 'w2', 10, { [SHALLOW]: 1 });
    expect(add(better, 'w3', 10, { [SHALLOW]: 1 }).mistakes[0]).toMatchObject({ state: 'open', baselineRate: 0.1, openedInWorkoutId: 'w1' });
  });
  it('refuses a closed or unknown workout', () => {
    const closed = { ...start, workouts: [workoutOn('w1', '2026-12-21', { state: 'done' })] };
    expect(() => add(closed, 'w1', 10, {})).toThrow('WORKOUT_CLOSED');
    expect(() => add(start, 'nobody', 10, {})).toThrow('NOT_FOUND');
  });
});

describe('the mistake to name', () => {
  const mistake = (id: string, changes: Partial<Mistake>): Mistake => ({
    id, exerciseId: 'push_up', fault: SHALLOW, state: 'open', firstSeenAt: NOW, lastSeenAt: NOW, timesRaised: 0,
    baselineRate: 0.3, latestRate: 0.3, openedInWorkoutId: 'w1', latestWorkoutId: 'w1', ...changes });
  const pick = (...mistakes: Mistake[]) => currentMistake({ ...start, mistakes }, ['push_up'])?.id;
  it('takes the newest, then the higher rate, then the fault order', () => {
    expect(pick(mistake('a', { lastSeenAt: '2026-12-01T00:00:00.000Z', latestRate: 0.9 }), mistake('b', {}))).toBe('b');
    expect(pick(mistake('a', {}), mistake('b', { fault: HIPS, latestRate: 0.4 }))).toBe('b');
    expect(pick(mistake('b', { fault: HIPS }), mistake('a', {}))).toBe('a');
  });
  it('leaves out fixed ones and other exercises', () => {
    expect(pick(mistake('a', { state: 'fixed' }), mistake('b', { exerciseId: 'curl', fault: 'curl.half_rep' }))).toBeUndefined();
  });
  it('seenIn looks at one workout only', () => {
    const fixed = add(add(start, 'w1', 10, { [SHALLOW]: 3 }), 'w2', 10, {});
    expect(seenIn(fixed, 'w2', ['push_up'])?.state).toBe('fixed');
    expect(seenIn(fixed, 'w2', ['squat'])).toBeUndefined();
    expect(seenIn(fixed, 'w1', ['push_up'])).toBeUndefined();
    expect(seenIn(add(fixed, 'w3', 10, {}), 'w3', ['push_up'])).toBeUndefined();
  });
  it('seenLastTime stops once the move was done again without the camera', () => {
    const counted = add(start, 'w1', 10, { [SHALLOW]: 3 });
    const [w1, w2, w3] = counted.workouts;
    const before = (second: Partial<Workout>) => seenLastTime({ ...counted, workouts: [{ ...w1!, state: 'done' }, { ...w2!, ...second }, w3!] }, w3!)?.fault;
    const log = (exerciseId: string) => ({ state: 'done' as const, log: { entries: [{ exerciseId, sets: [{ reps: 10 }] }], source: 'voice' as const, confirmedAt: NOW } });
    expect(before({})).toBe(SHALLOW);
    expect(before(log('squat'))).toBe(SHALLOW);
    expect(before(log('push_up'))).toBeUndefined();
  });
});
