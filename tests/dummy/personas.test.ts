import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Profile } from '@/contracts/profile';
import { SetRequest, Workout } from '@/contracts/workouts';
import { askForCall, claimCall } from '@/domain/calls';
import { setConsent } from '@/domain/consent';
import { buildFacts } from '@/domain/facts';
import { confirmLog } from '@/domain/log';
import { streak } from '@/domain/progress';
import { buildScript } from '@/domain/script/build';
import { addDays, localDate, toInstant } from '@/domain/time';
import type { PersonaId, UserDoc } from '@/domain/types';
import { normalise } from '@/domain/upkeep';
import { buildPersona } from '@/dummy/personas';
import { homeView } from '@/services/views';

const TODAY = '2026-12-26';
const at = (time: string) => toInstant(TODAY, time, 'Asia/Kolkata');
const ctx = (time: string) => ({ now: at(time), newId: () => randomUUID() });
const build = (id: PersonaId, time = '09:00') => buildPersona(id, ctx(time));
const SAMPLES = ['sample_beginner', 'skipped_yesterday', 'not_a_beginner'] as const;
const TIMES = ['00:00', '09:00', '17:59', '18:00', '19:00', '21:59', '22:00', '22:55', '23:00', '23:58'];

/** Days before base, type and end, newest first. */
const history = (doc: UserDoc, base: string) => doc.workouts.filter((workout) => workout.date < base && workout.date >= addDays(TODAY, -6)).reverse()
  .map((workout) => [[1, 2, 3, 4, 5, 6].find((n) => addDays(base, -n) === workout.date), workout.type[0], workout.state].join(' '));
const HISTORY = {
  sample_beginner: ['1 c done', '2 r done', '3 c done', '5 r done', '6 c done'],
  skipped_yesterday: ['1 r skipped', '2 c done', '3 r done', '5 c done', '6 r done'],
  not_a_beginner: ['1 c done', '2 r done', '3 c done', '5 r done'],
};
const STREAK = { sample_beginner: [5, 5], skipped_yesterday: [0, 4], not_a_beginner: [4, 4] };

describe.each(SAMPLES)('%s', (id) => {
  it.each(TIMES)('at %s: valid, up to date, right history, and a workout ahead', (time) => {
    const doc = build(id, time);
    Profile.parse(doc.profile);
    doc.workouts.forEach((workout) => Workout.parse(workout));
    doc.sets.forEach((set) => SetRequest.parse(set));
    expect(normalise(doc, ctx(time), { retry: false })).toBe(doc);

    expect(history(doc, TODAY)).toEqual(HISTORY[id]);
    const { current, best } = streak(doc.workouts);
    expect([current, best]).toEqual(STREAK[id]);

    const next = doc.workouts.find((workout) => workout.state === 'planned')!;
    expect(next).toMatchObject({ date: TODAY, type: 'calisthenics' });
    expect(next.startAt > at(time)).toBe(true);
    for (const workout of doc.workouts) expect(localDate(workout.startAt, 'Asia/Kolkata')).toBe(workout.date);
    expect([doc.consents, doc.devices, doc.calls]).toEqual([{}, [], []]);
  });
  it('logs every planned set of a done workout, 40 minutes after the start', () => {
    for (const workout of build(id).workouts.filter((item) => item.state === 'done')) {
      expect(workout.log).toMatchObject({ source: 'typed', felt: 'right' });
      expect(Date.parse(workout.doneAt!) - Date.parse(workout.startAt)).toBe(40 * 60_000);
      expect(workout.log?.entries.map((entry) => entry.sets.length)).toEqual(workout.items.map((item) => item.sets));
    }
  });
});

describe('the evening start', () => {
  it.each([['18:00', '19:00'], ['18:02', '19:05'], ['21:59', '23:00'], ['22:55', '23:55'], ['22:56', '23:59'], ['23:59', '23:59'], ['12:00', '19:00']])('at %s it is %s', (now, start) => {
    expect(build('sample_beginner', now).workouts.find((workout) => workout.state === 'planned')?.startAt).toBe(at(start));
  });
});

it.each(['09:00', '18:10', '21:00', '22:30', '23:50'])('at %s the settings show the workout of today, with the call before it', (now) => {
  const doc = build('sample_beginner', now);
  const { workoutTime, callTime } = doc.profile!;
  expect(at(workoutTime)).toBe(doc.workouts.find(({ state }) => state === 'planned')!.startAt);
  expect(callTime < workoutTime).toBe(true);
});

it.each(SAMPLES)('%s can train today and get the call after it, also just before midnight', (id) => {
  for (const time of ['22:00', '23:30', '23:59']) {
    const made = { ...build(id, time), consents: { calls: { granted: true, at: at(time) } } } as UserDoc;
    const workout = made.workouts.find(({ state }) => state === 'planned')!;
    const { doc, result } = confirmLog(made, ctx(time), { workoutId: workout.id, log: { entries: [], source: 'typed' } });
    expect(claimCall(doc, ctx(time), result.postCallId!).result).toMatchObject({ kind: 'post_workout', state: 'ringing' });
    expect(askForCall(doc, ctx(time), { kind: 'post_workout', delaySeconds: 0 }).result.workoutId).toBe(workout.id);
  }
});

it.each(['sample_beginner', 'skipped_yesterday'] as const)('%s has one shallow push-up mistake and 2x10 next', (id) => {
  const doc = build(id);
  expect(doc.sets).toHaveLength(1);
  expect(doc.sets[0]).toMatchObject({ source: 'simulated', variant: 'knee', reps: 10, faultyReps: { 'pushup.shallow': 3 } });
  expect(doc.mistakes).toHaveLength(1);
  expect(doc.mistakes[0]).toMatchObject({ state: 'open', fault: 'pushup.shallow', latestRate: 0.3 });
  const next = doc.workouts.find((workout) => workout.state === 'planned')!;
  expect(next.items[0]).toMatchObject({ exerciseId: 'push_up', variant: 'knee', sets: 2, reps: 10 });
});

it('on every weekday today has push-ups, and no strength day from today on is beside another one', () => {
  for (const id of SAMPLES) for (let ahead = 0; ahead < 7; ahead++) {
    const today = addDays(TODAY, ahead);
    const doc = buildPersona(id, { now: toInstant(today, '09:00', 'Asia/Kolkata'), newId: () => randomUUID() });
    const planned = doc.workouts.filter(({ state }) => state === 'planned');
    expect(planned[0]).toMatchObject({ date: today, type: 'calisthenics' });
    expect(planned[0]!.items[0]).toMatchObject({ exerciseId: 'push_up' });
    const strength = planned.filter(({ type }) => type !== 'yoga').map(({ date }) => date);
    expect(strength.filter((date) => strength.includes(addDays(date, 1))), `${id} on ${today}`).toEqual([]);
    expect(planned.map(({ date }) => date)).toHaveLength(6);
    if (id !== 'not_a_beginner') expect(doc.mistakes).toMatchObject([{ state: 'open', fault: 'pushup.shallow' }]);
  }
});

it('somebody who trains often has no form records, and a fresh start has nothing', () => {
  expect(build('not_a_beginner')).toMatchObject({ sets: [], mistakes: [], kind: 'sample' });
  expect(build('fresh_start')).toMatchObject({ kind: 'fresh', profile: null, workouts: [], sets: [], calls: [] });
});
it('gives every copy its own ID', () => {
  expect(build('sample_beginner').userId).not.toBe(build('sample_beginner').userId);
});

describe('the home page of the two people of the demo', () => {
  const marks = { sample_beginner: 'done', skipped_yesterday: 'skipped' } as const;
  it.each([
    // now, start, call before, whether that call is still to come, call after
    ['00:05', '7:00 PM', '6:30 PM', 'planned', '8:00 PM'], ['09:00', '7:00 PM', '6:30 PM', 'planned', '8:00 PM'],
    ['18:10', '7:10 PM', '6:40 PM', 'planned', '8:10 PM'], ['22:30', '11:30 PM', '11:00 PM', 'planned', '12:30 AM'],
    // Too late for a call half an hour before, because the workout stays today.
    ['23:50', '11:59 PM', '11:44 PM', 'over', '12:59 AM'],
  ])('at %s the workout is at %s, with calls at %s (%s) and %s', (time, start, before, state, after) => {
    for (const id of ['sample_beginner', 'skipped_yesterday'] as const) {
      const home = homeView(build(id, time), at(time));
      expect(home.days.map(({ mark }) => mark)).toEqual(['done', 'done', 'rest', 'done', 'done', marks[id], 'planned']);
      expect(home.days.map(({ date }) => date)).toEqual([6, 5, 4, 3, 2, 1, 0].map((ago) => addDays(TODAY, -ago)));
      expect(home.streak).toEqual(id === 'sample_beginner' ? { current: 5, best: 5 } : { current: 0, best: 4 });
      expect(home.plan.today).toMatchObject({ date: TODAY, mark: 'planned', workout: { when: `today at ${start}`, type: 'calisthenics' } });
      expect(home.plan.tomorrow).toMatchObject({ date: addDays(TODAY, 1), mark: 'planned', workout: { when: 'tomorrow at 7:00 PM' } });
      expect(home.callTimes).toMatchObject({ before: { clock: before, state }, after: { clock: after, state: 'planned' } });
      expect([home.callsConsent, home.tourSeen]).toEqual([false, false]);
    }
  });
  it.each(TIMES)('at %s the calls are planned after the yes, without a reminder beside the first one', (time) => {
    const { calls } = setConsent(build('sample_beginner', time), ctx(time), { kind: 'calls', granted: true });
    const today = calls.filter(({ dueAt }) => dueAt < toInstant(addDays(TODAY, 1), '03:00', 'Asia/Kolkata')).map(({ kind }) => kind);
    expect(today).toEqual(time >= '23:45' ? ['post_workout'] : ['pre_workout', 'post_workout']);
  });
  it('the next day follows the normal times', () => {
    const now = toInstant(addDays(TODAY, 1), '09:00', 'Asia/Kolkata');
    const home = homeView(normalise(build('sample_beginner', '22:30'), { ...ctx('22:30'), now }, { retry: false }), now);
    expect(home.plan.today.workout?.when).toBe('today at 7:00 PM');
    expect(home.callTimes).toMatchObject({ before: { clock: '6:45 PM' }, after: { clock: '8:00 PM' } });
  });
});

it.each(['sample_beginner', 'skipped_yesterday'] as const)('%s has more than three weeks to look back at, with the sets of each done day', (id) => {
  const home = homeView(build(id), at('09:00'));
  const all = [...home.past, ...home.days];
  expect(all.map(({ date }) => date)).toEqual(Array.from({ length: 25 }, (_, index) => addDays(TODAY, index - 24)));
  expect(new Set(all.slice(0, -1).map(({ mark }) => mark))).toEqual(new Set(['done', 'skipped', 'rest']));
  for (const day of all.filter(({ mark }) => mark === 'done')) expect(day.did?.length, day.date).toBeGreaterThan(0);
});

it('the coach knows that Ravi missed yesterday, and says it kindly', () => {
  const doc = setConsent(build('skipped_yesterday'), ctx('09:00'), { kind: 'calls', granted: true });
  const { doc: asked, result } = askForCall(doc, ctx('09:00'), { kind: 'pre_workout', delaySeconds: 0 });
  const facts = buildFacts(asked, ctx('09:00'), result);
  expect(facts).toMatchObject({
    user_name: 'Ravi', last_status: 'skipped', last_summary: 'Yesterday: the resistance workout did not happen', today_start: 'today at 7:00 PM',
  });
  const said = buildScript(result, facts, 'push-up depth').steps.find(({ id }) => id === 'last')!.say[0]!.speech;
  expect(said).toBe('The last workout did not happen. That is fine, we start again.');
});
