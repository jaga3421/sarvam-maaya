import { describe, expect, it } from 'vitest';
import { answerCall, connectCall, finishCall, putOff } from '@/domain/answered';
import { currentWorkout } from '@/domain/calls';
import { recordSet } from '@/domain/mistakes';
import { reportPain } from '@/domain/safety';
import { addMinutes, addSeconds } from '@/domain/time';
import type { Call, UserDoc, WorkoutLog } from '@/domain/types';
import { ctxAt, docOf, NOW, pushUps, workoutOn } from './build';

const callOf = (changes: Partial<Call> = {}): Call => ({
  id: 'c', workoutId: 'w', kind: 'pre_workout', dueAt: NOW, state: 'ringing', ringingAt: NOW, attempt: 1, origin: 'manual', events: [], ...changes });
const TODAY = workoutOn('w', '2026-12-26');
const docWith = (call: Partial<Call> = {}, changes: Partial<UserDoc> = {}) => docOf(undefined, { workouts: [TODAY], calls: [callOf(call)], ...changes });
const code = (work: () => unknown): string => {
  try { work(); return 'no error'; } catch (error) { return (error as { code: string }).code; }
};
const answer = (doc: UserDoc, now = NOW) => answerCall(doc, ctxAt(now), { callId: 'c', engine: 'scripted' });

describe('later and tomorrow', () => {
  it('later plans a call in 30 minutes', () => {
    const { doc, result } = putOff(docWith(), ctxAt(), { callId: 'c', choice: 'later' });
    const [old, later] = doc.calls;
    expect(old).toMatchObject({ state: 'moved', replacedBy: later!.id });
    expect(later).toMatchObject({ state: 'scheduled', origin: 'later', kind: 'pre_workout', workoutId: 'w', dueAt: addMinutes(NOW, 30) });
    expect(result.laterAt).toBe(later!.dueAt);
  });
  it('later plans nothing during rest', () => {
    const { doc, result } = putOff(docWith({}, { restUntil: addMinutes(NOW, 60) }), ctxAt(), { callId: 'c', choice: 'later' });
    expect(doc.calls.map((call) => call.state)).toEqual(['moved']);
    expect(result.laterAt).toBeNull();
  });
  it('tomorrow moves the workout and tells what made room', () => {
    const doc = docWith({}, { workouts: [TODAY, workoutOn('other', '2026-12-27')] });
    const moved = putOff(doc, ctxAt(), { callId: 'c', choice: 'tomorrow' });
    expect(moved.result.moved).toMatchObject({ when: 'tomorrow at 7:00 PM', shifted: { when: 'Monday 28 December at 7:00 PM' } });
    expect(moved.doc.calls[0]!.state).toBe('moved');
    expect(currentWorkout(moved.doc, 'w')!.date).toBe('2026-12-27');
  });
  it('are refused late, and tomorrow is refused for a second call', () => {
    for (const state of ['in_call', 'completed', 'missed', 'moved', 'scheduled'] as const) {
      expect(code(() => putOff(docWith({ state }), ctxAt(), { callId: 'c', choice: 'later' }))).toBe('CALL_CLOSED');
    }
    expect(code(() => putOff(docWith({ kind: 'post_workout' }), ctxAt(), { callId: 'c', choice: 'tomorrow' }))).toBe('INVALID_INPUT');
    expect(code(() => putOff(docWith(), ctxAt(), { callId: 'x', choice: 'later' }))).toBe('NOT_FOUND');
  });
});

describe('answer', () => {
  it('starts a ringing call, and gives the same call again within 30 seconds', () => {
    const { doc, result } = answer(docWith());
    expect(result).toMatchObject({ state: 'in_call', answeredAt: NOW, engine: 'scripted' });
    expect(answer(doc, addSeconds(NOW, 29))).toEqual({ doc, result });
    expect(code(() => answer(doc, addSeconds(NOW, 30)))).toBe('CALL_CLOSED');
    expect(code(() => answer(connectCall(doc, ctxAt(), { callId: 'c' })))).toBe('CALL_CLOSED');
  });
  it('steps down later than that, but never once connected', () => {
    const live = docWith({ state: 'in_call', answeredAt: NOW, engine: 'voice_agent' });
    const down = (doc: UserDoc) => answerCall(doc, ctxAt(addSeconds(NOW, 45)), { callId: 'c', engine: 'scripted', fallbackFrom: 'voice_agent' });
    expect(down(live).result).toMatchObject({ state: 'in_call', engine: 'scripted' });
    expect(code(() => down(connectCall(live, ctxAt(), { callId: 'c' })))).toBe('CALL_CLOSED');
  });
  it.each(['scheduled', 'completed', 'moved', 'missed', 'cancelled', 'failed'] as const)('refuses a %s call', (state) =>
    expect(code(() => answer(docWith({ state })))).toBe('CALL_CLOSED'));
});

describe('finish', () => {
  const withMistake = () => recordSet(
    docWith({}, { workouts: [workoutOn('old', '2026-12-25', { state: 'in_progress' }), TODAY] }), ctxAt(), pushUps('old', 10, { 'pushup.shallow': 3 }));
  const raised = (doc: UserDoc) => doc.mistakes[0]!.timesRaised;

  it.each([
    ['coach', 'completed', 1], ['user', 'completed', 1], ['timeout', 'completed', 1], ['network', 'failed', 0], ['error', 'failed', 0],
  ] as const)('by %s ends as %s and raises the mistake %i times, however often it is sent', (by, state, times) => {
    const once = finishCall(answer(withMistake()).doc, ctxAt(), { callId: 'c', by });
    expect(once.result).toMatchObject({ state, endedBy: by, endedAt: NOW });
    expect(raised(once.doc)).toBe(times);
    expect(finishCall(once.doc, ctxAt(), { callId: 'c', by: 'user' })).toEqual({ doc: once.doc, result: once.result });
  });
  it('raises the mistake it brought up, also when the call took that workout away', () => {
    const { doc } = answer(withMistake());
    const gone = { ...doc, workouts: doc.workouts.filter((workout) => workout.id !== 'w') };
    expect(raised(finishCall(gone, ctxAt(), { callId: 'c', by: 'coach' }).doc)).toBe(1);
  });
  it('refuses a call that was never answered', () => {
    expect(code(() => finishCall(docWith(), ctxAt(), { callId: 'c', by: 'user' }))).toBe('CALL_CLOSED');
  });

  const log: WorkoutLog = {
    source: 'typed', confirmedAt: NOW, entries: [{ exerciseId: 'push_up', variant: 'knee', sets: [{ reps: 10 }, { reps: 10 }] }] };
  const logged = (kind: Call['kind']) => answer(docWith({ kind }, {
    workouts: [workoutOn('w', '2026-12-26', { state: 'done', log }), workoutOn('later', '2026-12-28')] })).doc;
  it.each([['easy', 12], ['right', 10], ['hard', 8]] as const)('saves that it felt %s, and plans %i reps next', (felt, reps) => {
    const { doc } = finishCall(logged('post_workout'), ctxAt(), { callId: 'c', by: 'coach', outcome: { felt, source: 'taps' } });
    expect(doc.workouts[0]!.log!.felt).toBe(felt);
    expect(doc.workouts[1]!.items[0]!.reps).toBe(reps);
  });
  it('still saves the first answer that arrives after the call was closed without one', () => {
    const closed = finishCall(logged('post_workout'), ctxAt(), { callId: 'c', by: 'timeout' }).doc;
    const late = finishCall(closed, ctxAt(), { callId: 'c', by: 'coach', outcome: { felt: 'hard', source: 'taps' } });
    expect(late.result).toMatchObject({ state: 'completed', endedBy: 'timeout', outcome: { felt: 'hard' } });
    expect(late.doc.workouts[0]!.log!.felt).toBe('hard');
    expect(late.doc.workouts[1]!.items[0]!.reps).toBe(8);
    expect(finishCall(late.doc, ctxAt(), { callId: 'c', by: 'coach', outcome: { felt: 'easy', source: 'taps' } }).doc).toBe(late.doc);
  });
  it('adds to a closed call what the coach did not save, and an urgent report always', () => {
    const closed = finishCall(answer(docWith()).doc, ctxAt(), { callId: 'c', by: 'coach', outcome: { decision: 'tomorrow', source: 'hook' } }).doc;
    const pain = { area: 'knee', urgent: false } as const;
    const late = finishCall(closed, ctxAt(), { callId: 'c', by: 'user', outcome: { pain, source: 'taps' } });
    expect(late.result.outcome).toEqual({ decision: 'tomorrow', source: 'hook', pain });
    const urgent = finishCall(late.doc, ctxAt(), { callId: 'c', by: 'user', outcome: { pain: { ...pain, urgent: true }, source: 'taps' } });
    expect(urgent.result.outcome!.pain!.urgent).toBe(true);
    expect(finishCall(urgent.doc, ctxAt(), { callId: 'c', by: 'user', outcome: { pain, source: 'taps' } }).doc).toBe(urgent.doc);
  });
  it('comes to the same rest and workouts, whether an urgent report arrives before or after the end', () => {
    const report = (doc: UserDoc) => reportPain(doc, ctxAt(), { area: 'other', urgent: true, source: 'call', at: NOW }).doc;
    const end = (doc: UserDoc) => finishCall(doc, ctxAt(), { callId: 'c', by: 'user' }).doc;
    const [before, after] = [end(report(answer(docWith()).doc)), report(end(answer(docWith()).doc))];
    const whatCounts = ({ restUntil, workouts, calls }: UserDoc) =>
      ({ restUntil, workouts: workouts.map(({ date, state }) => [date, state]), calls: calls.map(({ state, endedBy }) => [state, endedBy]) });
    expect(after.restUntil).toBeTruthy();
    expect(whatCounts(after)).toEqual(whatCounts(before));
  });
  it('keeps the answer when the line drops, and ignores it in a first call', () => {
    const felt = (kind: Call['kind']) => finishCall(logged(kind), ctxAt(), { callId: 'c', by: 'network', outcome: { felt: 'hard', source: 'taps' } })
      .doc.workouts[0]!.log!.felt;
    expect([felt('post_workout'), felt('pre_workout')]).toEqual(['hard', undefined]);
  });
});
