import { describe, expect, it } from 'vitest';
import { insight, lastDays, streak, weekOf } from '@/domain/progress';
import { addDays } from '@/domain/time';
import type { FaultCode, Mistake, MistakeState, SetResult, Workout } from '@/domain/types';
import { docOf, NOW, profileOf, workoutOn } from './build';

const workout = (date: string, state: Workout['state'], reason?: Workout['reason']): Workout => ({
  id: `${date}-${state}`, date, startAt: `${date}T13:30:00.000Z`, state, reason, type: 'yoga', items: [], virtualPt: false, createdAt: NOW });
const row = (...states: (Workout['state'] | [Workout['state'], Workout['reason']])[]) => states.map((item, index) =>
  Array.isArray(item) ? workout(addDays('2026-12-10', index), ...item) : workout(addDays('2026-12-10', index), item));

describe('streak', () => {
  it('counts back to the last skipped one', () => {
    expect(streak(row('done', 'done', 'skipped', 'done', 'done', 'planned'))).toEqual({ current: 2, best: 2 });
    expect(streak(row('done', 'done', 'done', 'skipped'))).toEqual({ current: 0, best: 3 });
    expect(streak([])).toEqual({ current: 0, best: 0 });
  });
  it('ignores moved workouts, and those closed for a rest day or pain', () => {
    expect(streak(row('done', 'done', 'done', 'moved', 'done'))).toEqual({ current: 4, best: 4 });
    expect(streak(row('done', ['skipped', 'no_slot'], 'done', ['skipped', 'pain'], 'done'))).toEqual({ current: 3, best: 3 });
    expect(streak(row('done', ['skipped', 'day_passed'], 'done', ['skipped', 'user_skipped']))).toEqual({ current: 0, best: 1 });
  });
  it('goes by start time, not by position', () => {
    expect(streak(row('skipped', 'done', 'done').reverse())).toEqual({ current: 2, best: 2 });
  });
});

it('weekOf marks Monday to Sunday', () => {
  const week = weekOf([
    workout('2026-12-20', 'done'), workout('2026-12-21', 'done'), workout('2026-12-22', 'skipped', 'day_passed'),
    workout('2026-12-23', 'skipped', 'pain'), workout('2026-12-24', 'moved'), workout('2026-12-25', 'skipped', 'user_skipped'),
    workout('2026-12-25', 'done'), workout('2026-12-26', 'confirmed'),
  ], profileOf(), NOW);
  expect(week.days.map((day) => day.mark)).toEqual(['done', 'skipped', 'none', 'none', 'done', 'planned', 'rest']);
  expect(week.days[0].date).toBe('2026-12-21');
  expect(week).toMatchObject({ done: 2, goal: 6 });
});

it('weekOf counts a workout that pain ended, under its own mark', () => {
  const week = weekOf([workout('2026-12-25', 'done', 'pain'), workout('2026-12-26', 'done')], profileOf(), NOW, ({ reason }) => reason === 'pain');
  expect(week.days.slice(4, 6).map((day) => day.mark)).toEqual(['stopped', 'done']);
  expect(week.done).toBe(2);
});

describe('lastDays', () => {
  const marks = (...args: Parameters<typeof lastDays>) => lastDays(...args).map(({ mark }) => mark);
  it('ends today, with a mark for each day', () => {
    const days = lastDays([
      workout('2026-12-19', 'done'), workout('2026-12-21', 'done', 'pain'), workout('2026-12-22', 'skipped', 'day_passed'),
      workout('2026-12-24', 'moved'), workout('2026-12-25', 'in_progress'), workout('2026-12-26', 'planned'), workout('2026-12-27', 'planned'),
    ], profileOf(), NOW, ({ reason }) => reason === 'pain');
    expect(days.map(({ date }) => date)).toEqual(Array.from({ length: 7 }, (_, index) => addDays('2026-12-20', index)));
    expect(days.map(({ mark }) => mark)).toEqual(['rest', 'stopped', 'skipped', 'none', 'none', 'planned', 'planned']);
  });
  it('knows a workout that pain ended before anything was logged', () => {
    const closed = [workout('2026-12-24', 'skipped', 'pain'), workout('2026-12-25', 'skipped', 'pain')];
    expect(marks(closed, profileOf(), NOW, ({ date }) => date === '2026-12-24').slice(4)).toEqual(['stopped', 'none', 'none']);
  });
  it('has nothing for the days before the first workout, also when they are rest days', () => {
    const profile = profileOf({ restDays: [5, 6, 7] });
    expect(marks([workout('2026-12-24', 'done')], profile, NOW)).toEqual(['none', 'none', 'none', 'none', 'done', 'rest', 'rest']);
    expect(marks([], profile, NOW)).toEqual(['none', 'none', 'none', 'none', 'none', 'none', 'rest']);
  });
  it('goes by the day of the person', () => {
    expect(lastDays([], profileOf(), '2026-12-26T18:35:00.000Z').at(-1)!.date).toBe('2026-12-27');
  });
});

describe('insight', () => {
  const mistake = (state: MistakeState, changes: Partial<Mistake> = {}): Mistake => ({
    id: state, exerciseId: 'push_up', fault: 'pushup.shallow', state, firstSeenAt: NOW, lastSeenAt: NOW, timesRaised: 0,
    baselineRate: 0.3, latestRate: 0.3, openedInWorkoutId: 'w', latestWorkoutId: 'w', ...changes });
  const set = (changes: Partial<SetResult>): SetResult => ({
    id: 'set', workoutId: 'w', exerciseId: 'push_up', source: 'simulated', startedAt: NOW, endedAt: NOW, reps: 10,
    perRep: [], faultyReps: { 'pushup.shallow': 3 }, ...changes });
  const sets = [set({}), set({ workoutId: 'older' }), set({ source: 'typed', reps: 8 }), set({ exerciseId: 'curl' })];
  const say = (...mistakes: Mistake[]) => insight(docOf(profileOf(), { mistakes, sets, workouts })).text;
  const [counted, told] = [workoutOn('w', '2026-12-25', { state: 'done' }), workoutOn('told', '2026-12-26', { state: 'done' })];
  let workouts = [counted];

  it('says what the state calls for', () => {
    expect(say(mistake('open'))).toBe('Work on push-up depth: 3 of 10 reps last time.');
    expect(say(mistake('improving'))).toBe('Your push-up depth is improving.');
    expect(say(mistake('fixed'))).toBe('Push-up depth looks good now.');
    expect(say(mistake('improving', { exerciseId: 'warrior_2', fault: 'warrior2.arms_low' }))).toBe('Your warrior II arm height is improving.');
  });
  it('takes the newest, then the more frequent mistake', () => {
    const hips: FaultCode = 'pushup.hips_sag';
    expect(say(mistake('fixed', { lastSeenAt: '2026-12-20T00:00:00.000Z' }), mistake('improving', { fault: hips }))).toBe('Your push-up hip position is improving.');
    expect(say(mistake('fixed', { latestRate: 0 }), mistake('improving', { fault: hips, latestRate: 0.1 }))).toBe('Your push-up hip position is improving.');
  });
  it('says nothing about form after a workout without the camera', () => {
    workouts = [counted, told];
    expect(say(mistake('open'), mistake('fixed'))).toBe('Form check is not ready yet. Your form notes will show up here.');
    workouts = [counted];
  });
  it('has a first text for each level', () => {
    expect(insight(docOf())).toEqual({ text: 'Form check is not ready yet. Your form notes will show up here.', trend: 'none' });
    expect(insight(docOf(profileOf({ experience: 'regular' }))).text).toBe('Log a workout and your progress shows up here.');
  });
});
