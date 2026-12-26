import { describe, expect, it, vi } from 'vitest';
import { answerCall, finishCall, mayHaveTalked } from '@/domain/answered';
import { claimCall } from '@/domain/calls';
import type { Ctx } from '@/domain/ctx';
import { buildFacts } from '@/domain/facts';
import { EXERCISES } from '@/domain/library/exercises';
import { confirmLog } from '@/domain/log';
import { recordSet } from '@/domain/mistakes';
import { startWorkout } from '@/domain/plan';
import { insight, streak, weekOf } from '@/domain/progress';
import { reportPain } from '@/domain/safety';
import * as shortening from '@/domain/shorten';
import { targetFromLogs } from '@/domain/targets';
import { addDays, addMinutes, toInstant } from '@/domain/time';
import type { Call, CallEvent, Mistake, SetResult, UserDoc, Workout } from '@/domain/types';
import { normalise } from '@/domain/upkeep';
import { homeView } from '@/services/views';
import { ctxAt, docOf, profileOf, pushUps, workoutOn } from './build';

const { makeRoom, shorten } = shortening;
const TZ = 'Asia/Kolkata';
const FIRST_DAY = '2026-12-26';
const bytes = (doc: UserDoc) => new TextEncoder().encode(JSON.stringify(doc)).length;

/** One person's own row of IDs, so that two runs of the same life can be compared. */
function idsOf(): (now: string) => Ctx {
  let count = 0;
  return (now) => ({ now, newId: () => `00000000-0000-4000-8000-${String(++count).padStart(12, '0')}` });
}

/** The whole of one day: a call in the morning, a workout with checked sets, its log, and the second call. */
function live(doc: UserDoc, date: string, day: number, at: (now: string) => Ctx): UserDoc {
  const time = (clock: string) => toInstant(date, clock, TZ);
  let next = normalise(doc, at(time('08:00')), { retry: false });
  const workout = next.workouts.find((item) => item.date === date && item.state === 'planned');
  if (!workout) return next;
  next = talk(next, workout, 'pre_workout', time('08:00'), at);
  if (day % 17 === 5) return next;                              // this one is missed
  next = startWorkout(next, at(time('19:00')), { workoutId: workout.id, virtualPt: true });
  for (const [move, item] of workout.items.entries()) for (let set = 0; set < item.sets; set++) {
    const sent: SetResult = {
      id: at(time('19:00')).newId(), workoutId: workout.id, exerciseId: item.exerciseId, ...(item.variant && { variant: item.variant }),
      source: 'camera', startedAt: addMinutes(time('19:00'), move * 5 + set), endedAt: addMinutes(time('19:01'), move * 5 + set),
      ...(item.reps ? { reps: item.reps } : { holdSeconds: item.holdSeconds }), faultyReps: {}, rulesVersion: 'rules-2026-12',
      quality: { readingsPerSecond: 24.5, pausedMs: 120 },
      perRep: Array.from({ length: item.reps ?? item.holdSeconds! }, (_, index) => ({
        index, angles: { elbow: 91.4 + index, hip: 171.25, shoulder: 44.5 },
        faults: item.exerciseId === 'push_up' && index < (day >> 3) % 5 ? ['pushup.shallow' as const] : [],
      })),
    };
    next = recordSet(next, at(sent.endedAt), sent);
  }
  const entries = workout.items.map(({ exerciseId, variant, sets, reps, holdSeconds }) => ({
    exerciseId, ...(variant && { variant }), sets: Array.from({ length: sets }, () => (reps ? { reps } : { holdSeconds })) }));
  next = confirmLog(next, at(time('19:40')), {
    workoutId: workout.id, log: { entries, source: 'typed', note: 'Felt strong today, slept well.', felt: (['easy', 'right', 'hard'] as const)[day % 3] } }).doc;
  next = talk(next, workout, 'post_workout', time('19:41'), at);
  if (day % 90 === 40) next = reportPain(next, at(time('21:00')), { area: (['wrist', 'knee', 'neck'] as const)[day % 3]!, urgent: false, source: 'log' }).doc;
  // It gets better after three weeks.
  if (day % 90 === 61) next = { ...next, profile: { ...next.profile!, injuries: next.profile!.injuries.map((injury) => ({ ...injury, cleared: true })) } };
  return next;
}

function talk(doc: UserDoc, workout: Workout, kind: 'pre_workout' | 'post_workout', now: string, at: (now: string) => Ctx): UserDoc {
  const call = doc.calls.find((item) => item.workoutId === workout.id && item.kind === kind && item.state === 'scheduled');
  if (!call) return doc;
  let next = claimCall(doc, at(addMinutes(now, 1)), call.id).doc;
  next = answerCall(next, at(addMinutes(now, 1)), { callId: call.id, engine: 'voice_agent', tokenHash: 'a'.repeat(64) }).doc;
  const events: CallEvent[] = [{ at: now, action: 'link', key: 'a'.repeat(64), response: {} },
    { at: now, action: 'update_workout', key: 'confirm|||', response: { ok: true, say: 'Done. Your workout is today at 7:00 PM.', start: workout.startAt } }];
  next = { ...next, calls: next.calls.map((item) => (item.id === call.id ? { ...item, interactionId: 'interaction-0123456789', events } : item)) };
  return finishCall(next, at(addMinutes(now, 3)), { callId: call.id, by: 'coach' }).doc;
}

/** Everything that a page or the coach says about the past, and every target. */
function seen(doc: UserDoc, now: string) {
  const { injuries: _, ...profile } = doc.profile!;
  const open = doc.workouts.filter(({ state }) => state === 'planned');
  const [call] = doc.calls.filter(({ state, workoutId }) => state === 'scheduled' && workoutId === open[0]?.id);
  return {
    streak: streak(doc.workouts), insight: insight(doc), week: weekOf(doc.workouts, doc.profile!, now), home: homeView(doc, now), profile,
    targets: open.map(({ date, type, items }) => ({ date, type, items })), facts: call && buildFacts(doc, ctxAt(now), call),
    mistakes: doc.mistakes,
  };
}

const start = (): UserDoc => docOf(profileOf({ restDays: [7] }), { userId: '00000000-0000-4000-8000-00000000000a' });

describe('daily use', () => {
  it('for two years stays far under the limit', { timeout: 30_000 }, () => {
    const ids = idsOf();
    let doc = start();
    let largest = 0;
    for (let day = 0; day < 730; day++) {
      doc = live(doc, addDays(FIRST_DAY, day), day, ids);
      if (day % 7 === 0) largest = Math.max(largest, bytes(doc));
    }
    expect(doc.workouts.filter(({ state }) => state === 'done').length).toBeGreaterThan(550);
    expect(largest).toBeGreaterThan(100_000);
    expect(largest).toBeLessThan(250_000);
    // And when it is full one day, there is a lot to take away.
    const small = makeRoom({ ...doc, version: 2 }, doc, toInstant(addDays(FIRST_DAY, 730), '08:00', TZ), false, 1);
    expect(bytes(small)).toBeLessThan(100_000);
    expect(streak(small.workouts)).toEqual(streak(doc.workouts));
  });

  it('looks the same with and without shortening: streak, form note, targets, home page and what the coach knows', { timeout: 30_000 }, () => {
    let [short, whole] = [start(), start()];
    const [shortIds, wholeIds] = [idsOf(), idsOf()];
    const real = shortening.shorten;
    const spy = vi.spyOn(shortening, 'shorten');
    for (let day = 0; day < 250; day++) {
      const date = addDays(FIRST_DAY, day);
      spy.mockImplementation(real);
      short = live(short, date, day, shortIds);
      spy.mockImplementation((doc) => doc);
      whole = live(whole, date, day, wholeIds);
      const now = toInstant(date, '22:00', TZ);
      if (day % 3 === 0) expect(seen(short, now), date).toEqual(seen(whole, now));
    }
    // The other one was really never shortened.
    expect(whole.sets.length).toBeGreaterThan(1_000);
    expect(short.sets.length).toBeLessThan(200);
  });
});

const NOW = '2027-03-01T02:35:00.000Z';
const done = (id: string, date: string, changes: Partial<Workout> = {}): Workout => workoutOn(id, date, {
  state: 'done', doneAt: `${date}T14:00:00.000Z`, createdAt: `${date}T01:00:00.000Z`,
  log: { entries: [{ exerciseId: 'push_up', variant: 'knee', sets: [{ reps: 10 }, { reps: 10 }] }, { exerciseId: 'plank', sets: [{ holdSeconds: 15 }] }],
    note: 'fine', felt: 'easy', source: 'typed', confirmedAt: `${date}T14:00:00.000Z` }, ...changes });
const withPast = (workouts: Workout[], changes: Partial<UserDoc> = {}) => docOf(profileOf(), { workouts, ...changes });
const byId = (doc: UserDoc, id: string) => doc.workouts.find((workout) => workout.id === id);

describe('shorten', () => {
  it('returns the same document when nothing is old, and after a second time', () => {
    const recent = withPast([done('a', '2027-02-20')]);
    expect(shorten(recent, NOW)).toBe(recent);
    const old = withPast([done('a', '2027-01-01'), done('b', '2027-01-02'), done('c', '2027-02-28')]);
    const once = shorten(old, NOW);
    expect(once).not.toBe(old);
    expect(shorten(once, NOW)).toBe(once);
    const nobody = docOf(null);
    expect(shorten(nobody, NOW)).toBe(nobody);
  });
  it('keeps of an old workout only its place in the streak, and the newest log of each move', () => {
    const doc = shorten(withPast([
      done('a', '2027-01-01'), done('b', '2027-01-02', { items: workoutOn('x', NOW).items.slice(0, 1) }), done('c', '2027-02-28'),
      workoutOn('d', '2027-01-03', { state: 'moved' }), workoutOn('e', '2027-01-04', { state: 'skipped', reason: 'no_slot' }),
      workoutOn('f', '2027-01-05', { state: 'skipped', reason: 'user_skipped' }),
    ]), NOW);
    expect(doc.workouts.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'f']);
    expect(byId(doc, 'a')!.log!.entries.map(({ exerciseId }) => exerciseId)).toEqual(['plank']);
    expect(byId(doc, 'b')!.log!.entries.map(({ exerciseId }) => exerciseId)).toEqual(['push_up']);
    expect(byId(doc, 'b')!.log).toMatchObject({ felt: 'easy' });
    expect(byId(doc, 'b')!.log).not.toHaveProperty('note');
    expect(byId(doc, 'f')).toMatchObject({ items: [], reason: 'user_skipped' });
  });
  it('lets the coach still tell what was done last, however long ago', () => {
    const call: Call = { id: 'call', workoutId: 'now', kind: 'pre_workout', dueAt: NOW, state: 'scheduled', attempt: 1, origin: 'plan', events: [] };
    const planned = { exerciseId: 'push_up', variant: 'knee' as const, sets: 2, reps: 10, eachSide: false };
    const before = withPast([done('a', '2027-01-01'), done('b', '2027-01-02', { items: [planned] }), workoutOn('now', '2027-03-01')], { calls: [call] });
    const facts = buildFacts(shorten(before, NOW), ctxAt(NOW), call);
    expect(facts).toEqual(buildFacts(before, ctxAt(NOW), call));
    expect(facts).toMatchObject({ last_status: 'done', last_summary: expect.stringContaining('plank') });
  });
  it('still has a target after a pain report takes back the only recent log', () => {
    const past = [done('a', '2027-01-01'), done('b', '2027-02-28')];
    const painful = (doc: UserDoc) => doc.workouts.map((workout) => (workout.id === 'b' ? { ...workout, reason: 'pain' as const } : workout));
    const push = EXERCISES.find(({ id }) => id === 'push_up')!;
    expect(targetFromLogs(painful(shorten(withPast(past), NOW)), push, 'knee')).toEqual(targetFromLogs(painful(withPast(past)), push, 'knee'));
  });
  it('drops the reps after two days, the set after two weeks, and never the last session of a mistake', () => {
    const sets = [pushUps('a', 10, { 'pushup.shallow': 7 }, { faultyReps: { 'pushup.shallow': 7 } }), pushUps('b', 10, {}), pushUps('c', 10, {}), pushUps('d', 10, {})];
    const mistake: Mistake = { id: 'm', exerciseId: 'push_up', fault: 'pushup.shallow', state: 'open', firstSeenAt: NOW, lastSeenAt: NOW,
      timesRaised: 0, baselineRate: 0.7, latestRate: 0.7, openedInWorkoutId: 'a', latestWorkoutId: 'a' };
    const before = withPast([done('a', '2027-01-01'), done('b', '2027-01-02'), done('c', '2027-02-25'), done('d', '2027-02-28')], { sets, mistakes: [mistake] });
    const doc = shorten(before, NOW);
    expect(doc.sets.map(({ workoutId, perRep }) => [workoutId, perRep.length])).toEqual([['a', 0], ['c', 0], ['d', 10]]);
    expect(insight(doc)).toEqual(insight(before));
    expect(insight(doc).text).toContain('7 of 10 reps');
  });
  it('drops replies and tokens of a call after two days, keeps the mark of its link, and forgets it after two weeks', () => {
    const event = (action: CallEvent['action']): CallEvent => ({ at: NOW, action, key: 'k', response: {} });
    const call = (id: string, dueAt: string, changes: Partial<Call> = {}): Call => ({ id, workoutId: 'c', kind: 'pre_workout', dueAt, state: 'completed',
      attempt: 1, origin: 'plan', engine: 'voice_agent', tokenHash: 'h', tokenExpiresAt: dueAt, events: [event('link'), event('report_pain')], ...changes });
    const doc = shorten(withPast([done('c', '2027-02-28')], { calls: [
      call('old', '2027-02-10T02:30:00.000Z'), call('some', '2027-02-25T02:30:00.000Z'), call('new', '2027-02-28T02:30:00.000Z'),
      call('open', '2027-02-10T02:30:00.000Z', { state: 'in_call' })] }), NOW);
    expect(doc.calls.map(({ id, tokenHash, events }) => [id, tokenHash, events.length])).toEqual([['some', undefined, 1], ['new', 'h', 2], ['open', 'h', 2]]);
    expect(doc.calls.map(mayHaveTalked)).toEqual([true, true, true]);
  });
});

describe('makeRoom', () => {
  it('keeps every streak as it is, whatever the row of done and skipped days, also when yesterday becomes done', () => {
    for (let seed = 1; seed <= 200; seed++) {
      let state = seed;
      const past = Array.from({ length: 40 }, (_, i) => {
        state = (state * 48_271) % 2_147_483_647;
        const date = addDays('2027-01-20', i);
        return state % 4 ? done(`w${i}`, date) : workoutOn(`w${i}`, date, { state: 'skipped', reason: 'day_passed' });
      });
      const before = withPast(past);
      const small = makeRoom({ ...before }, before, NOW, false, 1);
      expect(streak(small.workouts), `seed ${seed}`).toEqual(streak(past));
      const redone = (workouts: Workout[]) => streak(workouts.map((item) => (item.date === '2027-02-28' ? { ...item, state: 'done' } : item)));
      expect(redone(small.workouts), `seed ${seed}`).toEqual(redone(past));
    }
  });
  const big = (count: number): UserDoc => withPast([workoutOn('now', '2027-03-01', { state: 'in_progress' })], {
    sets: Array.from({ length: count }, (_, i) => ({ ...pushUps('now', 10, {}), id: `set-${String(i).padEnd(300, '-')}` })) });
  it('refuses what makes a full document bigger, but lets it get smaller and lets a pain report through', () => {
    const before = big(1_000);
    expect(bytes(shorten(before, NOW, { days: 7, detailDays: 0, dropsStreaks: true }))).toBeGreaterThan(350_000);
    const more = { ...before, sets: [...before.sets, pushUps('now', 10, {})] };
    const full = makeRoom({ ...before }, before, NOW, true);
    expect(() => makeRoom({ ...full, sets: [...full.sets, ...more.sets.slice(-1)] }, full, NOW, false)).toThrow('TOO_LARGE');
    expect(makeRoom({ ...full, sets: full.sets.slice(1) }, full, NOW, false).sets).toHaveLength(999);
    const hurt = reportPain(full, ctxAt(NOW), { area: 'wrist', urgent: true, source: 'set' }).doc;
    expect(makeRoom(hurt, full, NOW, true).restUntil).toBeDefined();
  });
});
