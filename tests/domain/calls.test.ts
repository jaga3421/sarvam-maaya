import { describe, expect, it } from 'vitest';
import { callTimes, retimeCalls } from '@/domain/calls';
import { setConsent } from '@/domain/consent';
import { fillPlan, rebuildPlan } from '@/domain/plan';
import { localTime } from '@/domain/time';
import type { Profile } from '@/domain/types';
import { ctxAt, docOf, profileOf, workoutOn } from './build';

const workout = workoutOn('w', '2026-12-26');   // at 7 PM
const clock = (at: string | null) => at && localTime(at, 'Asia/Kolkata');
const times = (changes: Partial<Profile>) => {
  const { pre_workout, reminder, post_workout } = callTimes(workout, profileOf(changes));
  return [clock(pre_workout), clock(reminder), clock(post_workout)];
};

describe('callTimes', () => {
  it.each<[string, Partial<Profile>, (string | null)[]]>([
    ['at the call time, with a reminder long after it', { callTime: '08:00' }, ['08:00', '18:30', '20:00']],
    ['15 minutes before the start at the latest', { callTime: '18:50' }, ['18:45', null, '20:00']],
    ['also when the call time is after the start', { callTime: '21:00' }, ['18:45', null, '20:00']],
    ['a reminder 10 minutes after the call', { callTime: '18:20' }, ['18:20', '18:30', '20:00']],
    ['no reminder sooner after the call', { callTime: '18:21' }, ['18:21', null, '20:00']],
    ['the later reminder', { callTime: '18:30', reminderMinutes: 15 }, ['18:30', '18:45', '20:00']],
    ['no reminder in the same minute as the call', { callTime: '18:50', reminderMinutes: 15 }, ['18:45', null, '20:00']],
    ['the call after as the person wants it', { callAfterMinutes: 45 }, ['08:00', '18:30', '19:45']],
    ['also much later', { callAfterMinutes: 120 }, ['08:00', '18:30', '21:00']],
  ])('%s', (_, changes, expected) => expect(times(changes)).toEqual(expected));
});

it('a call planned at 18:50 for a workout at 19:00 rings at 18:45, and nobody is reminded', () => {
  const doc = setConsent(fillPlan(docOf(profileOf({ callTime: '18:50' }), { consents: {} }), ctxAt()), ctxAt(), { kind: 'calls', granted: true });
  const { id } = doc.workouts[0]!;
  expect(doc.calls.filter(({ workoutId }) => workoutId === id).map(({ kind, dueAt }) => [kind, clock(dueAt)]))
    .toEqual([['pre_workout', '18:45'], ['post_workout', '20:00']]);
});

it('a reminder that is no longer wanted is closed and gets no new one', () => {
  const doc = fillPlan(docOf(), ctxAt());
  const [first] = doc.workouts;
  const calls = retimeCalls(doc.calls, first!, profileOf({ callTime: '18:30' }), ctxAt(), undefined);
  const reminders = calls.filter(({ workoutId, kind }) => workoutId === first!.id && kind === 'reminder');
  expect(reminders).toMatchObject([{ state: 'moved' }]);
  expect(reminders[0]).not.toHaveProperty('replacedBy');
});

it('a new time for the call after moves the planned calls, and leaves the others', () => {
  const doc = fillPlan(docOf(), ctxAt());
  const { calls } = rebuildPlan({ ...doc, profile: profileOf({ callAfterMinutes: 90 }) }, ctxAt(), doc.profile);
  const after = calls.filter(({ kind, state }) => kind === 'post_workout' && state === 'scheduled');
  expect(after).toHaveLength(doc.workouts.length);
  expect(new Set(after.map(({ dueAt }) => clock(dueAt)))).toEqual(new Set(['20:30']));
  const others = (all: typeof calls) => all.filter(({ kind }) => kind !== 'post_workout');
  expect(others(calls)).toEqual(others(doc.calls));
});
