import { describe, expect, it } from 'vitest';
import { lastTime } from '@/domain/coach-line';
import { buildFacts, type FirstCallFacts, LEFT_OUT } from '@/domain/facts';
import { EXERCISES } from '@/domain/library/exercises';
import { spokenName } from '@/domain/library/names';
import { recordSet } from '@/domain/mistakes';
import { buildScript } from '@/domain/script/build';
import type { Call, CallKind, LanguageChoice, PlannedMove, UserDoc, Workout } from '@/domain/types';
import { ctxAt, docOf, injury, NOW, profileOf, pushUps, weighing, workoutOn } from './build';

const item = (exerciseId: string, sets: number, amount: Partial<PlannedMove>): PlannedMove => ({ exerciseId, sets, eachSide: false, ...amount });
const today = workoutOn('today', '2026-12-26', { items: [
  item('push_up', 2, { reps: 10, variant: 'knee' }), item('squat', 2, { reps: 8 }),
  item('glute_bridge', 2, { reps: 10 }), item('plank', 2, { holdSeconds: 15 })] });
const doneLog = (entries: NonNullable<Workout['log']>['entries']): Partial<Workout> =>
  ({ state: 'done', log: { entries, source: 'typed', confirmedAt: NOW, note: 'secret note' } });
const yesterday = workoutOn('yesterday', '2026-12-25', doneLog([
  { exerciseId: 'push_up', variant: 'knee', sets: [{ reps: 10 }, { reps: 10 }] }, { exerciseId: 'squat', sets: [{ reps: 8 }, { reps: 8 }] }]));
const next = workoutOn('next', '2026-12-28', { items: [item('warrior_2', 1, { holdSeconds: 20, eachSide: true })] });

const docWith = (workouts: Workout[], changes: Partial<UserDoc> = {}) => docOf(profileOf(), { workouts, ...changes });
const facts = (doc: UserDoc, kind: CallKind, now = NOW, workoutId = 'today'): Record<string, string> => {
  const call: Call = { id: 'call', workoutId, kind, dueAt: now, state: 'ringing', attempt: 1, origin: 'plan', events: [] };
  return buildFacts(doc, ctxAt(now), call);
};

describe('the first call', () => {
  it('gives the example facts', () => {
    expect(facts(docWith([yesterday, today, next]), 'pre_workout')).toEqual({
      user_name: 'Asha', local_now: 'Saturday 26 December, 8:05 AM', language_style: 'Simple Indian English.',
      last_status: 'done', last_summary: 'Yesterday: knee push-ups 2 sets of 10, squats 2 sets of 8',
      today_plan: 'Knee push-ups 2 sets of 10, squats 2 sets of 8, glute bridges 2 sets of 10, plank 2 holds of 15 seconds',
      today_start: 'today at 7:00 PM', form_point: 'none', form_cue: 'none', form_trend: 'none',
      meal_tip: 'none', stretch_tip: 'none',
    });
  });
  it('speaks about the workout of the call, also when it is tomorrow\u2019s', () => {
    const tomorrow = workoutOn('tomorrow', '2026-12-27');
    expect(facts(docWith([tomorrow]), 'pre_workout', NOW, 'tomorrow')).toMatchObject({
      today_start: 'tomorrow at 7:00 PM', last_status: 'none', last_summary: 'none' });
  });
  it('says "none" in lower case when there are no moves', () => {
    expect(facts(docWith([{ ...today, items: [] }]), 'pre_workout').today_plan).toBe('none');
    const blank = { ...today, ...doneLog([{ exerciseId: 'plank', sets: [{}] }]) };
    expect(facts(docWith([blank]), 'post_workout').workout_summary).toBe('none');
    expect(facts(docWith([{ ...blank, id: 'before', date: '2026-12-25', startAt: '2026-12-25T13:30:00.000Z' }, today]), 'pre_workout').last_summary)
      .toBe('Yesterday: the calisthenics workout was done');
  });
  it('says kindly that the last one did not happen, and never that pain stopped one', () => {
    const skipped = { ...yesterday, state: 'skipped' as const, reason: 'day_passed' as const, log: undefined };
    expect(facts(docWith([skipped, today]), 'pre_workout')).toMatchObject({
      last_status: 'skipped', last_summary: 'Yesterday: the calisthenics workout did not happen' });
    const hurt = { ...skipped, reason: 'pain' as const };
    expect(facts(docWith([hurt, today]), 'pre_workout').last_status).toBe('none');
  });
});

describe('a workout that pain ended', () => {
  const inFull = doneLog([{ exerciseId: 'push_up', variant: 'knee', sets: [{ reps: 10 }, { reps: 10 }] }, { exerciseId: 'plank', sets: [{ holdSeconds: 15 }, { holdSeconds: 15 }] }]);
  const inPart = doneLog([{ exerciseId: 'push_up', variant: 'knee', sets: [{ reps: 10 }] }]);
  const before = workoutOn('before', '2026-12-23', inFull);
  const on = (changes: Partial<Workout>) => workoutOn('hurt', '2026-12-25', changes);
  const told = (date: string, source: 'log' | 'setup' = 'log') => ({ profile: profileOf({ injuries: [{ ...injury('knee'), since: date, source }] }) });
  const said = (doc: UserDoc, kind: CallKind = 'pre_workout', id = 'today') => {
    const all = facts(doc, kind, NOW, id);
    expect(JSON.stringify(all)).not.toMatch(/pain|hurt|knee(?! push)|injur/i);
    return kind === 'pre_workout' ? [all.last_status, all.last_summary] : [all.workout_status, all.workout_summary];
  };
  const STOPPED = ['stopped early', 'Yesterday: they stopped early, and that was the right thing to do'];

  it.each<[string, Partial<Workout>, Partial<UserDoc>]>([
    ['logged after an urgent report', { ...inFull, reason: 'pain' }, {}],
    ['closed by the report on that day after it had begun', { state: 'skipped', reason: 'pain', doneAt: '2026-12-25T14:00:00.000Z' }, told('2026-12-25')],
    ['closed after some sets', { state: 'skipped', reason: 'pain' }, { sets: [pushUps('hurt', 5, {})] }],
    ['closed by a second report about the same place', { state: 'skipped', reason: 'pain', doneAt: '2026-12-25T14:00:00.000Z' }, { restUntil: '2026-12-26T14:00:00.000Z' }],
    ['ended by pain that was not urgent', inPart, told('2026-12-25')],
  ])('%s is told as stopped early', (_, changes, more) => {
    // While the rest lasts, that comes first.
    const [status, summary] = said(docWith([before, on(changes), today], more));
    expect([status, summary!.replace(/^They are resting until [^.]+\. No workout before that\. /, '')]).toEqual(STOPPED);
    expect(said(docWith([before, on(changes)], more), 'post_workout', 'hurt')).toEqual(['stopped early', 'none']);
  });
  it.each<[string, Partial<Workout>, Partial<UserDoc>, string]>([
    ['done in full on a day with pain', inFull, told('2026-12-25'), 'Yesterday'],
    ['short, but without pain', inPart, {}, 'Yesterday'],
    ['short, with an old injury', inPart, told('2026-12-20'), 'Yesterday'],
    ['closed by a rest that began before', { state: 'skipped', reason: 'pain' }, told('2026-12-24'), 'Wednesday'],
  ])('%s is told as before', (_, changes, more, day) => {
    const doc = docWith([before, on(changes), today], more);
    expect(facts(doc, 'pre_workout')).toMatchObject({ last_status: 'done', last_summary: expect.stringMatching(`^${day}: knee push-ups`) });
  });
  it.each<[string, Partial<UserDoc>]>([
    ['on the day of the report', told('2026-12-25')], ['by a rest that began the day before', told('2026-12-24')],
  ])('says nothing about one that was closed before it began, %s', (_, more) => {
    const closed = on({ state: 'skipped', reason: 'pain' });
    expect(said(docWith([before, closed, today], more))).toEqual(['done', expect.stringMatching(/^Wednesday: /)]);
    expect(said(docWith([closed, today], more))).toEqual(['none', 'none']);
    // Neither stopped nor missed, and no moves or ideas.
    expect(facts(docWith([closed], more), 'post_workout', NOW, 'hurt')).toMatchObject({ workout_status: 'none', workout_summary: 'none', form_point: 'none', recovery_tip: 'none', call_style: 'normal' });
  });
  it('never gets a written line', () => {
    const doc = docWith([before, on({ ...inFull, reason: 'pain' }), today]);
    const call: Call = { id: 'call', workoutId: 'today', kind: 'pre_workout', dueAt: NOW, state: 'ringing', attempt: 1, origin: 'plan', events: [] };
    expect(lastTime(doc, ctxAt(), call)).toBeNull();
    expect(JSON.stringify(buildFacts(doc, ctxAt(), call, 'You did it all.'))).not.toContain('Say:');
  });
});

describe('a workout without the move that hurt', () => {
  const saved = doneLog([{ exerciseId: 'push_up', variant: 'knee', sets: [{ reps: 4 }] }, { exerciseId: 'curl', sets: [{ reps: 8 }] }]);
  const doc = docWith([workoutOn('hurt', '2026-12-25', { ...saved, items: [{ exerciseId: 'curl', sets: 1, reps: 8, eachSide: false }] }), today],
    { profile: profileOf({ injuries: [{ ...injury('wrist'), area: 'other', since: '2026-12-25', source: 'set', exerciseId: 'push_up' }] }) });
  it('is told as finished in both calls, kindly, with what was done before the pain', () => {
    const [before, after] = [facts(doc, 'pre_workout'), facts(doc, 'post_workout', NOW, 'hurt')];
    expect(before).toMatchObject({ last_status: 'done', last_summary: `Yesterday: knee push-ups 1 set of 4, curls 1 set of 8. ${LEFT_OUT}` });
    expect(after).toMatchObject({ workout_status: 'done', workout_summary: `Knee push-ups 1 set of 4, curls 1 set of 8. ${LEFT_OUT}`, form_point: 'none' });
    expect(JSON.stringify([before, after])).not.toMatch(/pain|hurt|wrist|injur|stopped/i);
    const said = (kind: CallKind, all: Record<string, string>) => buildScript({ kind }, all as FirstCallFacts, '').steps.map(({ say }) => say[0]!.speech);
    expect(said('pre_workout', before)[1]).toBe('Last time you finished your workout. You left out a move, and that was the right thing to do.');
    expect(said('post_workout', after).slice(0, 3)).toEqual(['Well done, Asha. Workout finished.', 'You left out the move that hurt, and that was the right thing to do.', 'How did it feel?']);
  });
});

describe('the second call', () => {
  const evening = '2026-12-26T14:30:00.000Z';
  it('tells what was logged and what is next', () => {
    const done = { ...today, ...doneLog([
      { exerciseId: 'push_up', variant: 'full', sets: [{ reps: 10 }, { reps: 8 }, { reps: 6 }] },
      { exerciseId: 'warrior_2', sets: [{ holdSeconds: 20 }] }, { exerciseId: 'curl', sets: [{}] }]) };
    expect(facts(docWith([done, next]), 'post_workout', evening)).toMatchObject({
      workout_status: 'done', workout_summary: 'Push-ups 3 sets: 10, 8 and 6 reps, Warrior II 1 hold of 20 seconds each side',
      next_plan: 'Warrior II 1 hold of 20 seconds each side', next_start: 'Monday 28 December at 7:00 PM',
      meal_tip: 'none', recovery_tip: 'none' });
  });
  it('knows when nothing was logged and nothing is next', () => {
    expect(facts(docWith([today]), 'post_workout', evening)).toMatchObject({
      workout_status: 'not_logged', workout_summary: 'none', next_plan: 'none', next_start: 'none' });
  });
});

describe('after pain', () => {
  const evening = '2026-12-26T14:30:00.000Z';
  it('hears nothing about the moves after pain, even when ideas are there', () => {
    const set = recordSet(docWith([yesterday, today]), ctxAt(), pushUps('today', 10, { 'pushup.shallow': 4 }));
    expect(facts(set, 'post_workout', evening).form_trend).toBe('new');
    const doc = { ...set, workouts: [yesterday, { ...today, ...doneLog([{ exerciseId: 'push_up', variant: 'knee', sets: [{ reps: 5 }] }]), reason: 'pain' as const }] };
    const call: Call = { id: 'call', workoutId: 'today', kind: 'post_workout', dueAt: NOW, state: 'ringing', attempt: 1, origin: 'plan', events: [] };
    const none = Object.fromEntries(['form_point', 'form_cue', 'form_trend', 'meal_tip', 'recovery_tip'].map((name) => [name, 'none']));
    expect(buildFacts(doc, ctxAt(evening), call, '', { eats: 'Eats vegetarian.', food: ['Poha.'], stretches: ['Rest.'] })).toMatchObject({ workout_status: 'stopped early', ...none });
  });
});

describe('the form point', () => {
  const add = (doc: UserDoc, workoutId: string, shallow: number) =>
    recordSet(doc, ctxAt(), pushUps(workoutId, 10, { 'pushup.shallow': shallow }));
  const start = docWith(['2026-12-21', '2026-12-22', '2026-12-23'].map((date) => workoutOn(date, date)).concat(today));
  const form = (doc: UserDoc, workoutId = doc.sets.at(-1)!.workoutId, kind: CallKind = 'post_workout') => {
    const { form_point, form_cue, form_trend } = facts(doc, kind, NOW, workoutId);
    return [form_trend, form_point, form_cue];
  };
  const cue = 'Lower your chest until your elbows are well bent';
  it('goes from new to improving to fixed, or stays the same', () => {
    const first = add(start, '2026-12-21', 3);
    expect(form(first)).toEqual(['new', '3 of 10 push-ups were not deep enough', cue]);
    const second = add(first, '2026-12-22', 1);
    expect(form(second)).toEqual(['improving', '1 of 10 push-ups was not deep enough', cue]);
    expect(form(add(second, '2026-12-23', 0))).toEqual(['fixed', 'Push-up depth looks good now', 'none']);
    expect(form(add(first, '2026-12-22', 4))).toEqual(['same', '4 of 10 push-ups were not deep enough', cue]);
  });
  it('is only about sets that the camera counted in this very workout', () => {
    const none = ['none', 'none', 'none'];
    const older = add(start, '2026-12-23', 3);
    expect(form(older, 'today', 'pre_workout')).toEqual(none);
    const told = { ...older, workouts: older.workouts.map((workout) => (workout.id === 'today'
      ? { ...workout, ...doneLog([{ exerciseId: 'push_up', variant: 'knee', sets: [{ reps: 10 }, { reps: 8 }] }]) } : workout)) };
    expect(form(told, 'today')).toEqual(none);
    const fixed = add(older, 'today', 0);
    expect(form(fixed, 'today')).toEqual(['fixed', 'Push-up depth looks good now', 'none']);
    expect(form({ ...fixed, sets: [] }, '2026-12-22')).toEqual(none);
  });
  it('is left out when the workout has no such move', () => {
    const doc = add(start, '2026-12-21', 3);
    const plankOnly = { ...doc, workouts: doc.workouts.map((workout) => workout.id === '2026-12-21' ? { ...workout, items: [item('plank', 2, { holdSeconds: 15 })] } : workout) };
    expect(form(plankOnly)).toEqual(['none', 'none', 'none']);
  });
});

it.each<[LanguageChoice, string]>([
  [{ code: 'ta', mix: true }, 'Tanglish: everyday spoken Tamil mixed with common English words such as workout, set, time and push-up. Never formal or literary Tamil.'],
  [{ code: 'hi', mix: true }, 'Hinglish: everyday spoken Hindi mixed with common English words such as workout, set, time and push-up.'],
  [{ code: 'te', mix: true }, 'Everyday spoken Telugu mixed with common English words such as workout, set and time.'],
  [{ code: 'ta', mix: false }, 'Everyday spoken Tamil. Keep exercise names in English.'],
])('language style for %j', (language, expected) => {
  expect(facts({ ...docWith([today]), profile: profileOf({ language }) }, 'pre_workout').language_style).toBe(expected);
});

describe('limits', () => {
  const long = { ...today, ...doneLog(EXERCISES.slice(0, 12).map((move) => ({
    exerciseId: move.id, sets: Array.from({ length: 10 }, (_, i) => ({ reps: 100 + i, weightKg: 77 })) }))) };
  const profile = profileOf({
    displayName: 'Asha\n\u2028\tK', language: { code: 'ta', mix: true }, injuries: [injury('elbow')], loadKg: 13,
    measurements: [{ ...weighing(83.7).measurements[0], heightCm: 191, waistCm: 97 }] });
  const doc: UserDoc = { ...docWith([{ ...long, id: 'before', startAt: '2026-12-25T13:30:00.000Z', date: '2026-12-25' }, long, next]), userId: 'user-secret-id', profile };
  const all = (['pre_workout', 'post_workout'] as const).flatMap((kind) => Object.entries(facts(doc, kind)));

  it('keeps every fact to one line of at most 240 characters', () => {
    for (const [name, value] of all) {
      expect(value.length, name).toBeGreaterThan(0);
      expect(value.length, name).toBeLessThanOrEqual(240);
      expect(value, name).not.toMatch(/[\n\r\t\u2028]/);
    }
    expect(all[0]).toEqual(['user_name', 'Asha K']);
  });
  it('never holds body data, injuries, notes or the user ID', () => {
    const text = all.map(([, value]) => value).join(' | ');
    expect(text).not.toMatch(/83\.7|191|97|77|\bkg\b|elbow|secret|injur/i);
  });
  it('can say every move', () => {
    for (const { id } of EXERCISES) expect(spokenName(id)).not.toContain('_');
    expect(spokenName('push_up', 'wall')).toBe('wall push-ups');
  });
});

it('tells every call before a workout that the person rests, and until when', () => {
  const doc = docWith([yesterday, next], { restUntil: '2026-12-27T02:35:00.000Z' });
  expect(facts(doc, 'pre_workout', NOW, 'next').last_summary).toMatch(/^They are resting until tomorrow at 8:05 AM\. No workout before that\. Yesterday: knee push-ups/);
  expect(facts(docWith([next], { restUntil: '2026-12-27T02:35:00.000Z' }), 'pre_workout', NOW, 'next').last_summary).toBe('They are resting until tomorrow at 8:05 AM. No workout before that.');
  expect(facts({ ...doc, restUntil: NOW }, 'pre_workout', NOW, 'next').last_summary).toMatch(/^Yesterday/);
});
