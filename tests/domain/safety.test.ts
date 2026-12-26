import { describe, expect, it } from 'vitest';
import { claimCall } from '@/domain/calls';
import { EXERCISES } from '@/domain/library/exercises';
import { confirmLog } from '@/domain/log';
import { fillPlan, leftOut, rebuildPlan } from '@/domain/plan';
import { reportPain, type PainReport } from '@/domain/safety';
import { addMinutes } from '@/domain/time';
import type { Call, UserDoc } from '@/domain/types';
import { normalise } from '@/domain/upkeep';
import { ctxAt, docOf, NOW, planWithPushUps, profileOf } from './build';

const plan = planWithPushUps();
const report = (doc: UserDoc, changes: Partial<PainReport>) =>
  reportPain(doc, ctxAt(), { area: 'knee', urgent: false, source: 'call', ...changes });
const withFirst = (state: 'in_progress' | 'done'): UserDoc =>
  ({ ...plan, workouts: plan.workouts.map((workout, i) => i === 0 ? { ...workout, state } : workout) });
const idsIn = (doc: UserDoc) => doc.workouts.map((workout) => workout.items.map((item) => item.exerciseId));
const loadsKnee = (id: string) => EXERCISES.some((move) => move.id === id && move.loads.includes('knee'));

describe('reportPain', () => {
  it('takes knee moves out of every open workout, and says so', () => {
    const { doc, result } = report(plan, {});
    expect(idsIn(plan).flat().some(loadsKnee)).toBe(true);
    expect(idsIn(doc).flat().some(loadsKnee)).toBe(false);
    expect(doc.workouts.every((workout) => workout.items.length >= 3)).toBe(true);
    expect(doc.workouts.flatMap(({ items }) => items).filter(({ variant }) => variant).every(({ variant }) => variant === 'wall')).toBe(true);
    expect(doc.profile?.injuries).toMatchObject([{ area: 'knee', since: '2026-12-26', cleared: false, source: 'call' }]);
    expect(result).toEqual({ urgent: false, text: 'Stop that exercise now. I have taken out the moves that load your knee. '
      + 'If it still hurts, see a doctor or a physiotherapist before you train it again.' });
  });
  it('adds no second injury for the same area, but does after it was cleared', () => {
    const { doc } = report(plan, {});
    expect(report(doc, {}).doc.profile?.injuries).toHaveLength(1);
    const cleared = { ...doc, profile: { ...doc.profile!, injuries: doc.profile!.injuries.map((item) => ({ ...item, cleared: true })) } };
    expect(report(cleared, {}).doc.profile?.injuries).toHaveLength(2);
  });
  it('takes the moves out of a started workout, with the one that hurt, and leaves a done one', () => {
    const started = report(withFirst('in_progress'), { exerciseId: 'plank', source: 'set' }).doc.workouts[0];
    expect(started.state).toBe('in_progress');
    expect(started.items.map((item) => item.exerciseId)).toEqual(['glute_bridge']);
    // Another area leaves the push-ups on the knees where they are.
    expect(report(withFirst('in_progress'), { area: 'ankle' }).doc.workouts[0].items.map((item) => item.exerciseId)).toContain('push_up');
    expect(idsIn(report(withFirst('done'), {}).doc)[0]).toEqual(idsIn(plan)[0]);
  });
  it('for "other", takes out only the named move, and puts another in its place', () => {
    const { doc, result } = report(plan, { area: 'other', exerciseId: 'squat' });
    expect(idsIn(doc)[0]).toEqual(['push_up', 'glute_bridge', 'cat_cow', 'plank']);
    expect(result.text).not.toContain('taken out');
    expect(idsIn(report(plan, { area: 'other' }).doc)).toEqual(idsIn(plan));
  });
  it('keeps one open "other" injury for each move, and the move stays away until it is cleared', () => {
    let doc = report(plan, { area: 'other', exerciseId: 'squat' }).doc;
    doc = report(report(doc, { area: 'other', exerciseId: 'squat' }).doc, { area: 'other', exerciseId: 'plank' }).doc;
    expect(doc.profile?.injuries.map((item) => item.exerciseId)).toEqual(['squat', 'plank']);

    const has = (state: UserDoc, id: string) => idsIn(state).flat().includes(id);
    const later = normalise(report(doc, {}).doc, ctxAt('2026-12-30T02:35:00.000Z'), { retry: false });   // rebuilt, and new days added
    expect(later.workouts.length).toBeGreaterThan(plan.workouts.length);
    expect([has(later, 'squat'), has(later, 'plank')]).toEqual([false, false]);
    expect(leftOut(doc.profile!)).toContainEqual({ name: 'Squat', why: 'You told us this one hurts' });

    const profile = { ...doc.profile!, injuries: doc.profile!.injuries.map((item) => ({ ...item, cleared: true })) };
    const better = rebuildPlan({ ...doc, profile }, ctxAt(), doc.profile);
    expect(idsIn(better)).toEqual(idsIn(plan));
    expect(leftOut(profile).some((item) => item.name === 'Squat')).toBe(false);
  });
  it('drops a named move for every area, and remembers a second one', () => {
    const one = report(plan, { area: 'knee', exerciseId: 'plank' }).doc;
    const two = report(one, { area: 'knee', exerciseId: 'push_up' }).doc;
    expect(two.profile?.injuries.map((item) => [item.area, item.exerciseId])).toEqual([['knee', 'plank'], ['knee', 'push_up']]);
    expect(report(two, { area: 'knee', exerciseId: 'plank' }).doc.profile?.injuries).toHaveLength(2);
    expect(report(two, {}).doc.profile?.injuries).toHaveLength(2);
    const ids = idsIn(normalise(two, ctxAt('2026-12-30T02:35:00.000Z'), { retry: false })).flat();
    expect(ids).not.toContain('plank');
    expect(ids).not.toContain('push_up');
  });
  it('stops today when it is urgent, and today stays free', () => {
    const { doc, result } = report(plan, { area: 'other', urgent: true });
    expect(result).toEqual({ urgent: true,
      text: 'Stop now. Get medical help straight away, or ask someone near you to call for help. In India, dial 112.' });
    expect(doc.workouts[0]).toMatchObject({ state: 'skipped', reason: 'pain' });
    expect(doc.calls.filter((call) => call.workoutId === doc.workouts[0].id).every((call) => call.state === 'cancelled')).toBe(true);
    expect(doc.workouts[1].state).toBe('planned');
    expect(normalise(doc, ctxAt(), { retry: false })).toBe(doc);
    expect(report(withFirst('in_progress'), { urgent: true }).doc.workouts[0].state).toBe('skipped');
  });
});

describe('24 hours of rest after an urgent report', () => {
  const REST_ENDS = '2026-12-27T02:35:00.000Z';
  const urgent = (doc: UserDoc, now = NOW) => reportPain(doc, ctxAt(now), { area: 'other', urgent: true, source: 'log' }).doc;
  const waiting = (doc: UserDoc) => doc.calls.filter((call) => call.state === 'scheduled' || call.state === 'ringing');
  const extra = (changes: Partial<Call>): Call => ({
    id: 'extra', workoutId: plan.workouts[0].id, kind: 'post_workout', dueAt: NOW, state: 'scheduled', attempt: 1, origin: 'plan', events: [], ...changes });
  const log = { entries: [{ exerciseId: 'plank', sets: [{ holdSeconds: 15 }] }], source: 'typed' as const };

  it('is saved, and cancels the second call of a workout that is done', () => {
    const { doc, result } = confirmLog(plan, ctxAt(), { workoutId: plan.workouts[0].id, log });
    expect(result.postCallId).not.toBeNull();
    const rested = normalise(urgent(doc), ctxAt(), { retry: true });
    expect(rested.restUntil).toBe(REST_ENDS);
    expect(rested.workouts[0].state).toBe('done');
    expect(rested.calls.find((call) => call.id === result.postCallId)?.state).toBe('cancelled');
    expect(waiting(rested).every((call) => call.dueAt >= REST_ENDS)).toBe(true);
  });
  it('covers a workout just after midnight and its call tonight', () => {
    const late = fillPlan(docOf(profileOf({ workoutTime: '00:30', callTime: '23:45', restDays: [] })), ctxAt());
    const rested = urgent(late);
    expect(late.calls.some((call) => call.dueAt < REST_ENDS)).toBe(true);
    expect(waiting(rested).every((call) => call.dueAt >= REST_ENDS)).toBe(true);
    expect(rested.workouts.filter((workout) => workout.state === 'planned').every((workout) => workout.startAt >= REST_ENDS)).toBe(true);
    expect(normalise(rested, ctxAt(), { retry: true })).toBe(rested);
  });
  it.each(['00:30', '06:00', '08:04', '08:05', '19:00'])('nothing is planned or rung before it ends, with workouts at %s', (workoutTime) => {
    let doc = urgent(fillPlan(docOf(profileOf({ workoutTime, restDays: [] })), ctxAt()));
    for (let hour = 0; hour < 24; hour++) {
      const now = addMinutes(NOW, hour * 60);
      doc = normalise(doc, ctxAt(now), { retry: true });
      const before = doc.profile!;
      doc = rebuildPlan({ ...doc, profile: { ...before, workoutTime: hour % 2 ? workoutTime : '09:00' } }, ctxAt(now), before);
      expect(waiting(doc).filter((call) => call.dueAt < REST_ENDS)).toEqual([]);
      expect(doc.workouts.filter((workout) => workout.state === 'planned' && workout.startAt < REST_ENDS)).toEqual([]);
    }
    const after = normalise(doc, ctxAt(addMinutes(REST_ENDS, 1)), { retry: true });
    expect(after.workouts.some((workout) => workout.state === 'planned')).toBe(true);
  });
  it('makes no second call for a log, and no retry', () => {
    const started = { ...plan, workouts: plan.workouts.map((workout) => workout.date === '2026-12-28' ? { ...workout, state: 'in_progress' as const } : workout) };
    const monday = '2026-12-28';
    const resting = { ...started, restUntil: '2026-12-28T20:00:00.000Z' };
    const outcome = confirmLog(resting, ctxAt('2026-12-28T14:00:00.000Z'), { workoutId: started.workouts.find((item) => item.date === monday)!.id, log });
    expect(outcome.result.postCallId).toBeNull();
    const ringing = { ...plan, restUntil: REST_ENDS, calls: [extra({ kind: 'pre_workout', state: 'ringing', ringingAt: NOW })] };
    expect(normalise(ringing, ctxAt(addMinutes(NOW, 2)), { retry: true }).calls.map((call) => call.state)).toEqual(['missed']);
  });
  it('lets only a call the user asked for ring', () => {
    const rested = urgent(plan);
    const claim = (origin: Call['origin'], now = NOW) =>
      () => claimCall({ ...rested, calls: [extra({ origin })] }, ctxAt(now), 'extra').result.state;
    expect(claim('manual')()).toBe('ringing');
    for (const origin of ['plan', 'retry', 'later'] as const) expect(claim(origin)).toThrow('CALL_CLOSED');
    expect(claim('plan', REST_ENDS)()).toBe('ringing');
  });
  it('does not start without urgency', () => {
    expect(report(plan, {}).doc.restUntil).toBeUndefined();
  });
});
