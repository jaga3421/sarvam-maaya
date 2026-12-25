import { describe, expect, it } from 'vitest';
import { confirmLog } from '@/domain/log';
import { recordSet } from '@/domain/mistakes';
import { fillPlan } from '@/domain/plan';
import { streak } from '@/domain/progress';
import { toInstant } from '@/domain/time';
import type { Call, UserDoc } from '@/domain/types';
import { normalise } from '@/domain/upkeep';
import { ctxAt, docOf, profileOf, pushUps } from './build';

const at = (date: string, time: string) => toInstant(date, time, 'Asia/Kolkata');
const plan = fillPlan(docOf(), ctxAt());
const { id } = plan.workouts[0];
const log = {
  entries: [{ exerciseId: 'push_up', variant: 'knee' as const, sets: [{ reps: 6 }, { reps: 6 }] }],
  felt: 'easy' as const, source: 'typed' as const };
const confirm = (doc: UserDoc, now: string) => confirmLog(doc, ctxAt(now), { workoutId: id, log });
const calls = (doc: UserDoc) => doc.calls.filter((call) => call.workoutId === id).map((call) => [call.kind, call.state]);
const setPostCall = (changes: Partial<Call>): UserDoc => ({ ...plan, calls: plan.calls.map((call) =>
  call.workoutId === id && call.kind === 'post_workout' ? { ...call, ...changes } : call) });

describe('confirmLog', () => {
  const now = at('2026-12-26', '18:00');
  const { doc, result } = confirm(plan, now);
  it('closes the workout, sets later targets and makes the second call due', () => {
    expect(doc.workouts[0]).toMatchObject({ state: 'done', doneAt: now, log: { ...log, confirmedAt: now } });
    const later = doc.workouts.slice(1).flatMap((workout) => workout.items).filter((item) => item.exerciseId === 'push_up');
    expect(new Set(later.map((item) => item.reps))).toEqual(new Set([8]));
    expect(calls(doc)).toEqual([['reminder', 'cancelled'], ['post_workout', 'scheduled']]);
    expect(doc.calls.find((call) => call.id === result.postCallId)?.dueAt).toBe(now);
    expect(normalise(doc, ctxAt(now), { retry: false })).toBe(doc);
  });
  it('changes nothing the second time', () => {
    const again = confirm(doc, at('2026-12-26', '18:05'));
    expect(again.doc).toBe(doc);
    expect(again.result).toEqual(result);
    expect(streak(again.doc.workouts).current).toBe(1);
  });
  it('makes a second call when the planned one was already missed', () => {
    const late = confirm(setPostCall({ state: 'missed' }), at('2026-12-26', '22:00'));
    expect(late.result.postCallId).not.toBeNull();
    expect(calls(late.doc).at(-1)).toEqual(['post_workout', 'scheduled']);
  });
  it('makes none when it is happening or over, or without consent', () => {
    for (const state of ['ringing', 'in_call', 'completed'] as const) {
      const outcome = confirm(setPostCall({ state }), now);
      expect(outcome.result.postCallId).toBeNull();
      expect(calls(outcome.doc).at(-1)).toEqual(['post_workout', state]);
    }
    const quiet = confirm({ ...plan, calls: [], consents: {} }, now);
    expect(quiet.result.postCallId).toBeNull();
    expect(quiet.doc.calls).toEqual([]);
  });
  it('refuses a skipped or unknown workout', () => {
    const skipped = { ...plan, workouts: plan.workouts.map((workout) => ({ ...workout, state: 'skipped' as const })) };
    expect(() => confirm(skipped, now)).toThrow('WORKOUT_CLOSED');
    expect(() => confirm({ ...plan, workouts: [] }, now)).toThrow('NOT_FOUND');
  });
});

it('a late session takes sets and a log after midnight, and counts for the streak', () => {
  const late = profileOf({ workoutTime: '23:40' });
  let doc = fillPlan(docOf(late), ctxAt());
  const workoutId = doc.workouts[0].id;
  doc = recordSet(doc, ctxAt(at('2026-12-26', '23:50')), pushUps(workoutId, 6, {}));
  const now = ctxAt(at('2026-12-27', '02:59'));
  doc = normalise(doc, now, { retry: false });
  expect(normalise(doc, now, { retry: false })).toBe(doc);
  doc = recordSet(doc, now, pushUps(workoutId, 6, {}));
  doc = confirmLog(doc, now, { workoutId, log }).doc;
  expect(doc.workouts[0]).toMatchObject({ date: '2026-12-26', state: 'done', log: { source: 'typed' } });
  expect(doc.sets).toHaveLength(2);
  expect(streak(doc.workouts).current).toBe(1);
});
