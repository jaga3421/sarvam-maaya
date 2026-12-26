import { describe, expect, it } from 'vitest';
import { applyDecision } from '@/domain/schedule';
import { addMinutes, addSeconds, toInstant } from '@/domain/time';
import type { Call, SetResult, UserDoc, WorkoutState } from '@/domain/types';
import { normalise } from '@/domain/upkeep';
import { ctxAt, docOf, NOW, planWithPushUps } from './build';

const plan = planWithPushUps();
const [first] = plan.workouts;
const call = (changes: Partial<Call>): Call => ({
  id: 'call', workoutId: first.id, kind: 'pre_workout', dueAt: NOW, state: 'scheduled', attempt: 1, origin: 'plan', events: [], ...changes });
const only = (changes: Partial<Call>, state: WorkoutState = 'planned'): UserDoc => ({
  ...plan, workouts: plan.workouts.map((workout) => workout.id === first.id ? { ...workout, state } : workout), calls: [call(changes)] });

/** Runs it, and checks that a second run at the same moment changes nothing. */
function tidy(doc: UserDoc, now = NOW, retry = false): UserDoc {
  const once = normalise(doc, ctxAt(now), { retry });
  expect(normalise(once, ctxAt(now), { retry })).toBe(once);
  return once;
}
const stateAfter = (doc: UserDoc, now?: string) => tidy(doc, now).calls[0].state;

describe('normalise', () => {
  it('returns the same document when there is nothing to do', () => {
    expect(tidy(plan)).toBe(plan);
    const empty = docOf(null);
    expect(tidy(empty)).toBe(empty);
  });

  const NEXT_DAY = '2026-12-27T02:35:00.000Z';
  it('skips a past workout without sets', () => {
    const doc = tidy(plan, NEXT_DAY);
    expect(doc.workouts[0]).toMatchObject({ state: 'skipped', reason: 'day_passed' });
    expect(doc.workouts).toHaveLength(plan.workouts.length + 1);   // Saturday 2 January joins the plan
    expect(doc.workouts.at(-1)?.date).toBe('2027-01-02');
  });
  it('finishes a past workout from its sets, and carries the targets on', () => {
    const set = (id: string, changes: Partial<SetResult>): SetResult => ({
      id, workoutId: first.id, exerciseId: 'push_up', variant: 'knee', source: 'simulated', startedAt: '2026-12-26T13:30:00.000Z',
      endedAt: '2026-12-26T13:31:00.000Z', reps: 6, perRep: [], faultyReps: {}, ...changes });
    const doc = tidy({ ...only({}, 'in_progress'), sets: [
      set('a', { reps: 4 }), set('b', { reps: 4, endedAt: '2026-12-26T13:35:00.000Z' }),
      set('c', { exerciseId: 'plank', variant: undefined, reps: undefined, holdSeconds: 15 })] }, NEXT_DAY);
    expect(doc.workouts[0]).toMatchObject({ state: 'done', doneAt: '2026-12-26T13:35:00.000Z', log: { source: 'sets', entries: [
      { exerciseId: 'push_up', variant: 'knee', sets: [{ reps: 4 }, { reps: 4 }] }, { exerciseId: 'plank', sets: [{ holdSeconds: 15 }] }] } });
    const pushUps = doc.workouts.slice(1).flatMap((workout) => workout.items).filter((item) => item.exerciseId === 'push_up');
    expect(new Set(pushUps.map((item) => item.reps))).toEqual(new Set([4]));
  });

  describe('a session that runs past midnight', () => {
    const kolkata = (date: string, time: string) => toInstant(date, time, 'Asia/Kolkata');
    const stateAt = (state: WorkoutState, date: string, time: string) => tidy(only({}, state), kolkata(date, time)).workouts[0].state;
    it('stays open until 3 AM the next day', () => {
      expect(stateAt('in_progress', '2026-12-27', '00:00')).toBe('in_progress');
      expect(stateAt('in_progress', '2026-12-27', '02:59')).toBe('in_progress');
      expect(stateAt('in_progress', '2026-12-27', '03:00')).toBe('skipped');
    });
    it('is only for yesterday, and only once started', () => {
      expect(stateAt('in_progress', '2026-12-28', '01:00')).toBe('skipped');
      expect(stateAt('planned', '2026-12-27', '00:00')).toBe('skipped');
      expect(stateAt('confirmed', '2026-12-27', '00:00')).toBe('skipped');
    });
  });

  it('gives up a ring after 60 seconds', () => {
    const doc = only({ state: 'ringing', ringingAt: NOW });
    expect(stateAfter(doc, addSeconds(NOW, 59))).toBe('ringing');
    expect(stateAfter(doc, addSeconds(NOW, 60))).toBe('missed');
  });
  it('retries once, and only when asked to', () => {
    const now = addSeconds(NOW, 61);
    const ringing = { state: 'ringing', ringingAt: NOW } as const;
    expect(tidy(only(ringing), now).calls).toHaveLength(1);
    expect(tidy(only(ringing), now, true).calls[1]).toMatchObject({
      kind: 'pre_workout', attempt: 2, origin: 'retry', state: 'scheduled', dueAt: addMinutes(now, 5) });
    expect(tidy(only({ ...ringing, attempt: 2 }), now, true).calls).toHaveLength(1);
    expect(tidy(only({ ...ringing, kind: 'reminder' }), now, true).calls).toHaveLength(1);
    expect(tidy(only(ringing, 'skipped'), now, true).calls).toHaveLength(1);
    // Seen only hours later, for example after the timer stood still.
    expect(tidy(only(ringing), addMinutes(NOW, 11), true).calls).toHaveLength(1);
  });
  it('misses a call more than 10 minutes late', () => {
    expect(stateAfter(only({}), addMinutes(NOW, 10))).toBe('scheduled');
    expect(stateAfter(only({}), addMinutes(NOW, 11))).toBe('missed');
  });
  it('fails a call that has run for more than 6 minutes', () => {
    const doc = only({ state: 'in_call', answeredAt: NOW });
    expect(stateAfter(doc, addMinutes(NOW, 6))).toBe('in_call');
    expect(tidy(doc, addMinutes(NOW, 7)).calls[0]).toMatchObject({ state: 'failed', endedBy: 'timeout' });
  });
  it.each<[WorkoutState, Partial<Call>, string]>([
    ['skipped', {}, 'cancelled'],
    ['moved', { state: 'ringing', ringingAt: NOW }, 'cancelled'],
    ['done', { kind: 'reminder' }, 'cancelled'],
    ['done', { kind: 'post_workout' }, 'scheduled'],
    ['skipped', { kind: 'post_workout' }, 'cancelled'],
    ['skipped', { kind: 'post_workout', origin: 'manual' }, 'scheduled'],
  ])('%s workout, call %j: %s', (state, changes, expected) => expect(stateAfter(only(changes, state))).toBe(expected));

  it('lets a call go on after the workout is moved in it', () => {
    const doc = { ...plan, calls: [...plan.calls, call({ state: 'in_call', answeredAt: NOW })] };
    const moved = applyDecision(doc, ctxAt(), { workoutId: first.id, decision: { action: 'move', to: { day: 'tomorrow' } } }).doc;
    expect(tidy(moved).calls.find((item) => item.id === 'call')?.state).toBe('in_call');
  });
  it('stays quiet over ten days of upkeep', () => {
    let doc = plan;
    for (let day = 1; day <= 10; day++) doc = tidy(doc, addMinutes(NOW, day * 1440));
    const dates = doc.workouts.map((workout) => workout.date);
    expect(new Set(dates).size).toBe(dates.length);
  });
});
