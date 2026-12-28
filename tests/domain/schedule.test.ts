import { describe, expect, it } from 'vitest';
import { claimCall } from '@/domain/calls';
import { DomainError } from '@/domain/errors';
import { fillPlan } from '@/domain/plan';
import { applyDecision, resolveStart, type Decision, type Stop } from '@/domain/schedule';
import { toInstant } from '@/domain/time';
import type { Call, CallKind, UserDoc, Workout } from '@/domain/types';
import { ctxAt, docOf, NOW, profileOf } from './build';

const at = (date: string, time: string) => toInstant(date, time, 'Asia/Kolkata');
const SATURDAY = '2026-12-26';
const TOMORROW: Decision = { action: 'move', to: { day: 'tomorrow' } };
const today = (time: string): Decision => ({ action: 'move', to: { day: 'today', time } });

function errorOf(run: () => unknown): { code: string; details?: Record<string, unknown> } {
  try { run(); } catch (error) {
    if (error instanceof DomainError) return { code: error.code, details: error.details };
    throw error;
  }
  throw new Error('nothing was thrown');
}

describe('resolveStart', () => {
  type To = Parameters<typeof resolveStart>[0];
  it.each<[string, To, string]>([
    [NOW, { day: 'today', time: '16:00' }, '2026-12-26T10:30:00.000Z'],
    [NOW, { day: 'today', time: '18:30' }, '2026-12-26T13:00:00.000Z'],
    [NOW, { inMinutes: 60 }, '2026-12-26T03:35:00.000Z'],
    ['2026-12-26T02:37:20.000Z', { inMinutes: 60 }, at(SATURDAY, '09:10')],
    [NOW, { day: 'tomorrow' }, '2026-12-27T13:30:00.000Z'],
    [NOW, { day: 'tomorrow', time: '07:00' }, '2026-12-27T01:30:00.000Z'],
    [at(SATURDAY, '23:40'), { inMinutes: 60 }, '2026-12-26T19:10:00.000Z'],
    [NOW, { day: 'today', time: '08:10' }, at(SATURDAY, '08:10')],
  ])('at %s, %j gives %s', (now, to, expected) => expect(resolveStart(to, now, profileOf())).toBe(expected));

  it.each<[string, To, string]>([
    [NOW, { day: 'today', time: '04:00' }, 'today at 4:00 PM'],
    [at(SATURDAY, '21:00'), { day: 'today', time: '16:00' }, 'tomorrow at 4:00 PM'],
    [at(SATURDAY, '21:00'), { day: 'today', time: '04:00' }, 'tomorrow at 4:00 AM'],
    [at(SATURDAY, '21:00'), { day: 'today' }, 'tomorrow at 7:00 PM'],
    [NOW, { day: 'today', time: '08:09' }, 'today at 8:09 PM'],
  ])('at %s, %j is past and suggests %s', (now, to, suggestion) => {
    expect(errorOf(() => resolveStart(to, now, profileOf()))).toEqual({ code: 'TIME_PAST', details: { suggestion } });
  });
  it.each([4, 1081, Number.NaN])('refuses %s minutes', (inMinutes) => {
    expect(errorOf(() => resolveStart({ inMinutes }, NOW, profileOf())).code).toBe('TIME_RANGE');
  });
  it('allows 5 and 1080 minutes', () => {
    expect(resolveStart({ inMinutes: 5 }, NOW, profileOf())).toBe(at(SATURDAY, '08:10'));
    expect(resolveStart({ inMinutes: 1080 }, NOW, profileOf())).toBe(at('2026-12-27', '02:05'));
  });
});

const plan = fillPlan(docOf(), ctxAt());
const first = plan.workouts[0];
const decide = (doc: UserDoc, decision: Decision | Stop, now = NOW, workoutId = first.id) =>
  applyDecision(doc, ctxAt(now), { workoutId, decision });
const callsOf = (doc: UserDoc, workoutId: string, kind?: CallKind) =>
  doc.calls.filter((call) => call.workoutId === workoutId && (!kind || call.kind === kind));
const withCall = (doc: UserDoc, changes: Partial<Call>): UserDoc => ({ ...doc, calls: [...doc.calls, {
  id: 'extra', workoutId: first.id, kind: 'pre_workout', dueAt: NOW, state: 'scheduled', attempt: 1, origin: 'plan', events: [], ...changes }] });
const withFirst = (doc: UserDoc, changes: Partial<Workout>): UserDoc =>
  ({ ...doc, workouts: doc.workouts.map((workout) => workout.id === first.id ? { ...workout, ...changes } : workout) });

describe('confirm and skip', () => {
  it('confirms, also twice', () => {
    const once = decide(plan, { action: 'confirm' });
    expect(once.result).toEqual({ workoutId: first.id, state: 'confirmed', startAt: first.startAt, when: 'today at 7:00 PM' });
    expect(decide(once.doc, { action: 'confirm' }).doc).toEqual(once.doc);
  });
  it('confirms up to an hour after the start', () => {
    expect(decide(plan, { action: 'confirm' }, at(SATURDAY, '20:00')).result.state).toBe('confirmed');
    expect(errorOf(() => decide(plan, { action: 'confirm' }, at(SATURDAY, '20:01'))).code).toBe('TIME_PAST');
  });
  it('skips and cancels waiting calls, but not the call it is said in', () => {
    const { doc, result } = decide(withCall(plan, { state: 'in_call', answeredAt: NOW }), { action: 'skip' });
    expect(result.state).toBe('skipped');
    expect(doc.workouts[0].reason).toBe('user_skipped');
    expect(callsOf(doc, first.id).map((call) => call.state)).toEqual(['cancelled', 'cancelled', 'in_call']);
  });
  it.each(['in_progress', 'done', 'moved', 'skipped'] as const)('refuses every decision on a %s workout', (state) => {
    const doc = withFirst(plan, { state });
    for (const decision of [{ action: 'confirm' }, { action: 'skip' }, TOMORROW, today('16:00')] as Decision[]) {
      expect(errorOf(() => decide(doc, decision)).code).toBe('WORKOUT_CLOSED');
    }
  });
  it('stop closes a workout, also a started one, and says nothing about why', () => {
    for (const state of ['planned', 'confirmed', 'in_progress'] as const) {
      const before = withFirst(plan, { state });
      const { doc, result } = decide(before, { action: 'stop' });
      const id = result.workoutId;
      expect(before.calls.some((item) => item.workoutId === id && item.state === 'scheduled')).toBe(true);
      expect(doc.workouts.find((item) => item.id === id)).toMatchObject({ state: 'skipped', reason: 'user_skipped' });
      expect(doc.calls.filter((item) => item.workoutId === id && ['scheduled', 'ringing'].includes(item.state))).toEqual([]);
      expect([doc.restUntil, doc.profile!.injuries]).toEqual([plan.restUntil, plan.profile!.injuries]);
    }
  });
  it.each(['done', 'moved', 'skipped'] as const)('stop leaves a %s workout as it is', (state) => {
    const doc = withFirst(plan, { state });
    const after = decide(doc, { action: 'stop' });
    expect(after.doc).toEqual(doc);
    expect(after.result.state).toBe(state);
  });
  it('needs a profile and a known workout', () => {
    expect(errorOf(() => decide(docOf(null), { action: 'skip' })).code).toBe('PROFILE_NEEDED');
    expect(errorOf(() => decide(plan, { action: 'skip' }, NOW, 'nobody')).code).toBe('NOT_FOUND');
  });
});

describe('a new time on the same date', () => {
  it('moving to 4, 5, then 4 ends at 4 with one active reminder', () => {
    let doc = plan;
    for (const time of ['16:00', '17:00', '16:00']) doc = decide(doc, today(time)).doc;
    expect(doc.workouts).toHaveLength(plan.workouts.length);
    expect(doc.workouts[0]).toMatchObject({ id: first.id, state: 'confirmed', startAt: at(SATURDAY, '16:00') });
    const waiting = callsOf(doc, first.id).filter((call) => call.state === 'scheduled');
    expect(waiting.map((call) => [call.kind, call.dueAt])).toEqual([
      ['reminder', at(SATURDAY, '15:30')], ['post_workout', at(SATURDAY, '17:00')]]);
    for (const call of callsOf(doc, first.id).filter((item) => item.state === 'moved')) {
      expect(doc.calls.some((other) => other.id === call.replacedBy)).toBe(true);
    }
  });
  it('keeps a first call at least 10 minutes before the new start, otherwise cancels it', () => {
    const doc = withCall(plan, { dueAt: at(SATURDAY, '15:50') });
    expect(callsOf(decide(doc, today('16:00')).doc, first.id, 'pre_workout')[0].state).toBe('scheduled');
    expect(callsOf(decide(doc, today('15:55')).doc, first.id, 'pre_workout')[0].state).toBe('cancelled');
  });
  it('reminds again when the first reminder was already sent', () => {
    const now = at(SATURDAY, '18:40');
    const sent = { ...plan, calls: plan.calls.map((call) =>
      call.workoutId === first.id && call.kind === 'reminder' ? { ...call, state: 'completed' as const } : call) };
    expect(callsOf(decide(sent, today('21:00'), now).doc, first.id, 'reminder').map((call) => [call.state, call.dueAt]))
      .toEqual([['completed', at(SATURDAY, '18:30')], ['scheduled', at(SATURDAY, '20:30')]]);
  });
  it('brings the first call forward when it would come too late, and then sends no reminder', () => {
    const doc = fillPlan(docOf(profileOf({ callTime: '18:30' })), ctxAt());
    const { id } = doc.workouts[0];
    const moved = decide(doc, today('16:00'), NOW, id).doc;
    expect(callsOf(moved, id, 'pre_workout').map((call) => [call.state, call.dueAt]))
      .toEqual([['cancelled', at(SATURDAY, '18:30')], ['scheduled', at(SATURDAY, '15:45')]]);
    expect(callsOf(moved, id, 'reminder')).toEqual([]);
    const late = decide(doc, today('16:00'), at(SATURDAY, '15:50'), id).doc;
    expect(callsOf(late, id, 'pre_workout').map((call) => call.state)).toEqual(['cancelled']);
  });
  it('makes no calls without consent', () => {
    const doc = fillPlan(docOf(profileOf(), { consents: {} }), ctxAt());
    const [workout] = doc.workouts;
    expect(decide(doc, today('16:00'), NOW, workout.id).doc.calls).toEqual([]);
    expect(decide(doc, TOMORROW, NOW, workout.id).doc.calls).toEqual([]);
  });
});

describe('a new date', () => {
  it('Saturday to tomorrow lands on the rest day and shifts nothing', () => {
    const { doc, result } = decide(plan, TOMORROW);
    expect(result).toMatchObject({ state: 'planned', startAt: at('2026-12-27', '19:00'), when: 'tomorrow at 7:00 PM' });
    expect(result.shifted).toBeUndefined();
    expect(doc.workouts[0]).toMatchObject({ state: 'moved', reason: 'user_moved' });
    expect(doc.workouts.at(-1)).toMatchObject({
      id: result.workoutId, date: '2026-12-27', movedFrom: first.id, type: first.type, items: first.items, virtualPt: first.virtualPt });
    expect(callsOf(doc, first.id).every((call) => call.state === 'moved' && call.replacedBy)).toBe(true);
    expect(callsOf(doc, result.workoutId).map((call) => call.state)).toEqual(['scheduled', 'scheduled', 'scheduled']);
    expect(doc.workouts.slice(1, -1)).toEqual(plan.workouts.slice(1));
  });

  const monday = '2026-12-28T02:35:00.000Z';
  const later = fillPlan(plan, ctxAt(monday));
  const on = (doc: UserDoc, date: string) => doc.workouts.find((workout) => workout.date === date)!;

  it('Monday to tomorrow displaces Tuesday to Monday 4 January', () => {
    const { doc, result } = decide(later, TOMORROW, monday, on(later, '2026-12-28').id);
    expect(result.when).toBe('tomorrow at 7:00 PM');
    expect(result.shifted?.when).toBe('Monday 4 January at 7:00 PM');
    const tuesday = on(later, '2026-12-29');
    expect(doc.workouts.find((workout) => workout.id === tuesday.id)).toMatchObject({ state: 'moved', reason: 'shifted' });
    expect(doc.workouts.find((workout) => workout.id === result.shifted?.workoutId)).toMatchObject({
      date: '2027-01-04', state: 'planned', type: tuesday.type, movedFrom: tuesday.id });
    const tuesdays = doc.workouts.filter((workout) => workout.date === '2026-12-29' && workout.state === 'planned');
    expect(tuesdays.map((workout) => workout.id)).toEqual([result.workoutId]);
  });
  it('swaps when tomorrow\u2019s workout is brought to today', () => {
    const { doc, result } = decide(later, today('20:00'), monday, on(later, '2026-12-29').id);
    expect(result.when).toBe('today at 8:00 PM');
    expect(result.shifted?.when).toBe('tomorrow at 7:00 PM');
    expect(doc.workouts.filter((workout) => workout.date === '2026-12-28' && workout.state === 'planned')).toHaveLength(1);
  });
  it('drops the displaced workout when no day is free for 21 days', () => {
    const profile = profileOf({ restDays: [1, 3, 4, 5, 6, 7] });
    const tuesday = on(later, '2026-12-29');
    const taken = ['2027-01-05', '2027-01-12', '2027-01-19'].map((date): Workout => ({ ...tuesday, id: date, date }));
    const { doc, result } = decide({ ...later, profile, workouts: [...later.workouts, ...taken] }, TOMORROW, monday, on(later, '2026-12-28').id);
    expect(result).not.toHaveProperty('shifted');
    expect(result.dropped).toEqual({ workoutId: tuesday.id, when: 'tomorrow at 7:00 PM' });
    expect(doc.workouts.find((workout) => workout.id === tuesday.id)).toMatchObject({ state: 'skipped', reason: 'no_slot' });
    expect(callsOf(doc, tuesday.id).every((call) => call.state === 'cancelled')).toBe(true);
  });
  it('does not push aside a workout that has started', () => {
    const started = { ...later, workouts: later.workouts.map((workout) => workout.date === '2026-12-28' ? { ...workout, state: 'in_progress' as const } : workout) };
    expect(errorOf(() => decide(started, today('20:00'), monday, on(later, '2026-12-29').id)).code).toBe('WORKOUT_CLOSED');
  });
  it('60 minutes from 11:40 PM is the next date', () => {
    const { doc, result } = decide(plan, { action: 'move', to: { inMinutes: 60 } }, at(SATURDAY, '23:40'));
    expect(doc.workouts.at(-1)).toMatchObject({ id: result.workoutId, date: '2026-12-27', startAt: '2026-12-26T19:10:00.000Z' });
  });
});

describe('claimCall', () => {
  const reminder = callsOf(plan, first.id, 'reminder')[0];
  it('rings a due call once', () => {
    const { doc, result } = claimCall(plan, ctxAt(reminder.dueAt), reminder.id);
    expect(result).toMatchObject({ id: reminder.id, state: 'ringing', ringingAt: reminder.dueAt });
    expect(errorOf(() => claimCall(doc, ctxAt(reminder.dueAt), reminder.id)).code).toBe('CALL_CLOSED');
  });
  it('needs a due time, unless the user asked for the call', () => {
    expect(errorOf(() => claimCall(plan, ctxAt(), reminder.id)).code).toBe('CALL_CLOSED');
    expect(claimCall(withCall(plan, { origin: 'manual', dueAt: reminder.dueAt }), ctxAt(), 'extra').result.state).toBe('ringing');
  });
  it.each(['ringing', 'in_call'] as const)('is busy while another call is %s', (state) => {
    expect(errorOf(() => claimCall(withCall(plan, { state }), ctxAt(reminder.dueAt), reminder.id)).code).toBe('CALL_BUSY');
  });
  it('does not know other calls', () => {
    expect(errorOf(() => claimCall(plan, ctxAt(), 'nobody')).code).toBe('NOT_FOUND');
  });
});
