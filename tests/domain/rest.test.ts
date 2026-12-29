import { describe, expect, it } from 'vitest';
import { putOff } from '@/domain/answered';
import { askForCall, claimCall, claimLostCall } from '@/domain/calls';
import type { DomainError } from '@/domain/errors';
import { confirmLog } from '@/domain/log';
import { recordSet } from '@/domain/mistakes';
import { fillPlan, rebuildPlan, startWorkout } from '@/domain/plan';
import { streak } from '@/domain/progress';
import { endedForPain, leftOutForPain, reportedAt, stoppedEarly, withoutLeftOut } from '@/domain/rest';
import { type PainReport, reportPain } from '@/domain/safety';
import { applyDecision, type Decision, type Stop } from '@/domain/schedule';
import { addMinutes } from '@/domain/time';
import type { LogEntry, UserDoc, Workout } from '@/domain/types';
import { normalise } from '@/domain/upkeep';
import { ctxAt, docOf, injury, NOW, planWithPushUps, profileOf, pushUps, workoutOn } from './build';

const HOUR = 60;
const hours = (count: number) => addMinutes(NOW, count * HOUR);
const plan = fillPlan(docOf(), ctxAt());
const { id } = plan.workouts[0]!;
const decide = (doc: UserDoc, decision: Decision | Stop, now = NOW, workoutId = id) => applyDecision(doc, ctxAt(now), { workoutId, decision }).doc;
const report = (doc: UserDoc, more: Partial<PainReport> = {}, now = NOW) =>
  reportPain(doc, ctxAt(now), { area: 'knee', urgent: false, source: 'log', ...more }).doc;
const refusal = (work: () => unknown): Pick<DomainError, 'code' | 'details'> | null => {
  try {
    work();
    return null;
  } catch (error) {
    const { code, details } = error as DomainError;
    return { code, details };
  }
};
const first = (doc: UserDoc) => doc.workouts.find((workout) => workout.id === id)!;

describe('the time of a report', () => {
  it('is never in the future and at most 48 hours ago', () => {
    expect(reportedAt(undefined, NOW)).toBe(NOW);
    expect(reportedAt(hours(5), NOW)).toBe(NOW);
    expect(reportedAt(hours(-47), NOW)).toBe(hours(-47));
    expect(reportedAt(hours(-500), NOW)).toBe(hours(-48));
  });
  it('starts the rest and dates the injury, however late the report arrives', () => {
    const doc = report(plan, { urgent: true, at: NOW }, hours(10));
    expect(doc.restUntil).toBe(hours(24));
    expect(report(plan, { at: NOW }, hours(20)).profile!.injuries.at(-1)!.since).toBe('2026-12-26');
    expect(report(plan, { urgent: true, at: hours(40) }).restUntil).toBe(hours(24));
  });
  it('closes nothing when the rest would be over, and never shortens a rest', () => {
    const late = normalise(plan, ctxAt(hours(30)), { retry: false });
    const doc = report(late, { area: 'neck', urgent: true, at: NOW }, hours(30));
    expect(doc.restUntil).toBeUndefined();
    expect(doc.workouts.map(({ state }) => state)).toEqual(late.workouts.map(({ state }) => state));
    const resting = report(plan, { urgent: true });
    expect(report(resting, { urgent: true, at: hours(-20) }).restUntil).toBe(hours(24));
  });
});

describe('a knee report for a workout with knee push-ups', () => {
  const full = planWithPushUps();
  const under = startWorkout(full, ctxAt(), { workoutId: full.workouts[0]!.id, virtualPt: true });
  const kneeOnes = (doc: UserDoc) => doc.workouts.filter(({ state }) => ['planned', 'confirmed', 'in_progress'].includes(state))
    .flatMap(({ items }) => items).filter(({ variant }) => variant === 'knee' || variant === 'full');
  it('that arrives late takes them out of the started workout and the plan, and dates the injury', () => {
    expect(kneeOnes(under).length).toBeGreaterThan(1);
    const doc = report(under, { at: NOW }, hours(2));
    expect(doc.workouts[0]).toMatchObject({ state: 'in_progress', virtualPt: false });
    expect(doc.workouts[0]!.items.length).toBeGreaterThan(0);
    expect(kneeOnes(doc)).toEqual([]);
    expect(doc.profile!.injuries.at(-1)).toMatchObject({ area: 'knee', since: '2026-12-26' });
    expect(doc.restUntil).toBeUndefined();
  });
  it('that is urgent closes it and holds the rest, also when the rest days change in that time', () => {
    const doc = report(under, { urgent: true });
    expect(doc.workouts[0]).toMatchObject({ state: 'skipped', reason: 'pain' });
    expect([doc.restUntil, kneeOnes(doc)]).toEqual([hours(24), []]);
    const moved = rebuildPlan({ ...doc, profile: { ...doc.profile!, restDays: [3] } }, ctxAt(hours(1)), doc.profile);
    const open = moved.workouts.filter(({ state }) => state === 'planned');
    expect(open.length).toBeGreaterThan(3);
    expect(open.filter(({ startAt }) => startAt < moved.restUntil!)).toEqual([]);
    expect([moved.restUntil, kneeOnes(moved)]).toEqual([hours(24), []]);
  });
});

describe('a stop with a rest', () => {
  const started = startWorkout(plan, ctxAt(), { workoutId: id, virtualPt: true });
  const stop: Stop = { action: 'stop', restFrom: NOW };
  it('does what the urgent report would have done to the days ahead', () => {
    const [stopped, reported] = [decide(started, stop, hours(1)), report(started, { area: 'other', urgent: true, at: NOW }, hours(1))];
    const seen = ({ restUntil, workouts, calls }: UserDoc) =>
      ({ restUntil, workouts: workouts.map(({ date, state, reason }) => [date, state, reason]), calls: calls.map(({ kind, dueAt, state }) => [kind, dueAt, state]) });
    expect(seen(stopped)).toEqual(seen(reported));
    expect(stopped.restUntil).toBe(hours(24));
    expect(stopped.profile).toEqual(started.profile);
  });
  it('is the same when it is sent twice, also for a workout that was closed meanwhile', () => {
    const once = decide(started, stop);
    expect(decide(once, stop, hours(2)).restUntil).toBe(once.restUntil);
    expect(first(decide(once, stop, hours(2)))).toEqual(first(once));
    expect(decide(decide(plan, { action: 'skip' }), stop).restUntil).toBe(hours(24));
  });
  it('does not break the streak, and without a rest it only ends the workout', () => {
    const before = { ...started, workouts: [workoutOn('old', '2026-12-25', { state: 'done' }), ...started.workouts] };
    expect(streak(decide(before, stop).workouts).current).toBe(1);
    const plain = decide(before, { action: 'stop' });
    expect(plain.restUntil).toBeUndefined();
    expect(first(plain)).toMatchObject({ state: 'skipped', reason: 'user_skipped' });
  });
  it('still ends the workout when the rest is over', () => {
    const late: UserDoc = { ...started, workouts: [workoutOn(id, '2026-12-27', { state: 'in_progress' })] };
    const doc = decide(late, stop, hours(30));
    expect(doc.restUntil).toBeUndefined();
    expect(first(doc).state).toBe('skipped');
  });
});

describe('during the rest', () => {
  const evening = '2026-12-27T13:30:00.000Z';
  const inside: UserDoc = { ...plan, restUntil: hours(24), workouts: [workoutOn(id, '2026-12-26'), workoutOn('later', '2026-12-28')] };
  const until = { code: 'RESTING', details: { until: 'tomorrow at 8:05 AM' } };
  it('no workout starts, also not with its first set', () => {
    expect(refusal(() => startWorkout(inside, ctxAt(), { workoutId: id, virtualPt: true }))).toEqual(until);
    expect(refusal(() => recordSet(inside, ctxAt(), pushUps(id, 5, {})))).toEqual(until);
    expect(refusal(() => startWorkout({ ...inside, workouts: [workoutOn(id, '2026-12-27')] }, ctxAt(hours(24)), { workoutId: id, virtualPt: true }))).toBeNull();
  });
  it('no workout moves to a time in it, but to one after it', () => {
    expect(refusal(() => decide(inside, { action: 'move', to: { inMinutes: 60 } }))).toEqual(until);
    expect(refusal(() => decide(inside, { action: 'move', to: { day: 'today', time: '20:00' } }))).toEqual(until);
    expect(refusal(() => decide(inside, { action: 'move', to: { day: 'tomorrow', time: '07:00' } }))).toEqual(until);
    const moved = decide(inside, { action: 'move', to: { day: 'tomorrow', time: '19:00' } });
    expect(moved.workouts.at(-1)).toMatchObject({ startAt: evening, state: 'planned' });
  });
  it('"Tomorrow" on a ringing call does not move into it either', () => {
    const asked = askForCall(inside, ctxAt(), { kind: 'pre_workout', delaySeconds: 0 });
    const early = { ...asked.doc, profile: profileOf({ workoutTime: '06:00' }) };
    const ringing = claimCall(early, ctxAt(), asked.result.id).doc;
    expect(refusal(() => putOff(ringing, ctxAt(), { callId: asked.result.id, choice: 'tomorrow' }))).toEqual(until);
  });
});

describe('a log and a report that arrive together', () => {
  const log = {
    entries: [{ exerciseId: 'push_up', variant: 'knee' as const, sets: [{ reps: 10 }, { reps: 10 }] }], felt: 'easy' as const, source: 'typed' as const,
  };
  const save = (doc: UserDoc) => confirmLog(doc, ctxAt(hours(1)), { workoutId: id, log });
  // Every other place hurts already, so one more leaves nothing to do.
  const sore = fillPlan(docOf(profileOf({ injuries: (['wrist', 'shoulder', 'back', 'hip', 'ankle', 'elbow', 'neck'] as const).map((area) => injury(area)) })), ctxAt());
  const cases: [string, UserDoc, Partial<PainReport>, boolean][] = [
    ['urgent', plan, { urgent: true }, true], ['knee', plan, {}, false],
    ['the last place', { ...plan, profile: sore.profile }, {}, true],
  ];
  const seen = ({ restUntil, profile, workouts, calls }: UserDoc) => ({
    restUntil, injuries: profile!.injuries.map(({ area, cleared }) => [area, cleared]),
    first: (({ state, reason, log: saved }: Workout) => ({ state, reason, saved }))(workouts.find((workout) => workout.id === id)!),
    others: workouts.filter((workout) => workout.id !== id).map(({ date, state, items }) => [date, state, state === 'skipped' ? 'closed' : items]),
    calls: calls.filter(({ state }) => state === 'scheduled' || state === 'ringing').map(({ kind, dueAt, workoutId }) => [kind, dueAt, workoutId]).toSorted(),
  });
  it.each(cases)('%s: both orders end the same', (_, doc, pain, closes) => {
    const logFirst = report(save(doc).doc, pain, hours(1));
    const reported = report(doc, pain, hours(1));
    const { doc: painFirst, result } = save(reported);
    expect(seen(painFirst)).toEqual(seen(logFirst));
    expect(first(painFirst)).toMatchObject({ state: 'done', log: { entries: log.entries } });
    expect(first(reported).state).toBe(closes ? 'skipped' : 'planned');
    if (!closes) return expect(result.postCallId).not.toBeNull();
    expect(result.postCallId).toBeNull();
    for (const end of [painFirst, logFirst]) {
      expect(end.calls.some((call) => call.workoutId === id && ['scheduled', 'ringing'].includes(call.state))).toBe(false);
      expect(claimLostCall(end, ctxAt(hours(2)))).toBe(end);
      const targets = end.workouts.filter(({ state }) => state !== 'skipped' && state !== 'done').flatMap(({ items }) => items).filter(({ exerciseId }) => exerciseId === 'push_up').map(({ reps }) => reps);
      const before = doc.workouts.flatMap(({ items }) => items).find(({ exerciseId }) => exerciseId === 'push_up')!.reps;
      expect(targets.every((reps) => reps === before)).toBe(true);
    }
  });
  it('is only for its own day, and only for pain', () => {
    const closed = report(plan, { urgent: true });
    expect(refusal(() => confirmLog(closed, ctxAt(hours(24)), { workoutId: id, log }))?.code).toBe('WORKOUT_CLOSED');
    expect(refusal(() => save(decide(plan, { action: 'skip' })))?.code).toBe('WORKOUT_CLOSED');
    expect(streak(save(closed).doc.workouts).current).toBe(1);
  });
});

describe('a workout without the move that hurt', () => {
  const day = '2026-12-26';
  const items = [
    { exerciseId: 'push_up', variant: 'knee' as const, sets: 2, reps: 10, eachSide: false },
    { exerciseId: 'squat', sets: 2, reps: 10, eachSide: false }, { exerciseId: 'plank', sets: 2, holdSeconds: 15, eachSide: false },
  ];
  const begun = docOf(profileOf(), { workouts: [workoutOn('w', day, { state: 'in_progress', items })] });
  const one = { exerciseId: 'push_up', variant: 'knee' as const, sets: [{ reps: 4 }] };
  const squats = (sets: number) => ({ exerciseId: 'squat', sets: Array.from({ length: sets }, () => ({ reps: 10 })) });
  const save = (doc: UserDoc, entries: LogEntry[]) => confirmLog(doc, ctxAt(hours(1)), { workoutId: 'w', log: { entries, source: 'typed' } }).doc;
  const hurt = { area: 'wrist', exerciseId: 'push_up', source: 'set' } as const;
  const left = report(begun, hurt).workouts[0]!.items.map(({ exerciseId }) => exerciseId);
  const all: LogEntry[] = [one, ...left.map((exerciseId) => (exerciseId === 'squat' ? squats(2) : { exerciseId, sets: [{ holdSeconds: 15 }, { holdSeconds: 15 }] }))];
  const seen = (doc: UserDoc) => {
    const workout = doc.workouts.find((item) => item.id === 'w')!;
    return [workout.state, leftOutForPain(doc, workout), endedForPain(doc, workout), stoppedEarly(doc, workout)];
  };

  it('is finished when every set that was left is done, whichever came first', () => {
    expect(left).toContain('squat');
    const saved = save(report(begun, hurt), all);
    expect(seen(saved)).toEqual(['done', true, false, false]);
    expect(seen(report(save(begun, all), hurt, hours(1)))).toEqual(['done', true, false, false]);
    expect(streak(saved.workouts).current).toBe(1);
    expect(saved.calls.some(({ kind, state }) => kind === 'post_workout' && state === 'scheduled')).toBe(true);
    // What was done before the pain is told too. A move without any set is not.
    const names = (doc: UserDoc) => withoutLeftOut(doc, doc.workouts[0]!).log!.entries.map(({ exerciseId }) => exerciseId);
    expect(names(saved)).toEqual(['push_up', ...left]);
    expect(names(save(report(begun, hurt), all.slice(1)))).toEqual(left);
  });
  it('is stopped early when a set is missing, or when nothing was left to do', () => {
    expect(seen(save(report(begun, hurt), [one, squats(1)]))).toEqual(['done', false, true, true]);
    const alone = { ...begun, workouts: [{ ...begun.workouts[0]!, items: items.slice(0, 1) }] };
    expect(seen(save(report(alone, hurt), [one]))).toEqual(['done', false, true, true]);
  });
  it('is a rest when pain took out every move before a set was done, and no open workout', () => {
    const alone = { ...begun, workouts: [{ ...begun.workouts[0]!, items: items.slice(0, 1) }] };
    const [closed] = report(alone, hurt).workouts;
    expect(closed).toMatchObject({ state: 'skipped', reason: 'pain', items: [] });
    const set = { id: 's', workoutId: 'w', exerciseId: 'push_up', variant: 'knee' as const, reps: 4, source: 'typed' as const, faultyReps: {}, at: hours(0) } as unknown as UserDoc['sets'][number];
    expect(report({ ...alone, sets: [set] }, hurt).workouts[0]!.state).toBe('in_progress');
  });
  it('is never one after an urgent report, whichever came first', () => {
    const urgent = { ...hurt, urgent: true };
    expect(seen(save(report(begun, urgent), all))).toEqual(['done', false, true, true]);
    expect(seen(report(save(begun, all), urgent, hours(1)))).toEqual(['done', false, true, true]);
    expect(seen(report(save(report(begun, hurt), all), { urgent: true, source: 'call' }, hours(1)))).toEqual(['done', false, true, true]);
  });
  it('stays finished when they tell her on the phone that it still hurts', () => {
    expect(seen(report(save(report(begun, hurt), all), { area: 'neck', source: 'call' }, hours(1)))).toEqual(['done', true, false, false]);
  });
});
