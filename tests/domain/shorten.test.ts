import { describe, expect, it, vi } from 'vitest';
import { mayHaveTalked } from '@/domain/answered';
import { buildFacts } from '@/domain/facts';
import { EXERCISES } from '@/domain/library/exercises';
import { sessionOf } from '@/domain/mistakes';
import { insight, streak, weekOf } from '@/domain/progress';
import { reportPain } from '@/domain/safety';
import * as shortening from '@/domain/shorten';
import { targetFromLogs } from '@/domain/targets';
import { addDays, toInstant } from '@/domain/time';
import type { Call, CallEvent, Mistake, UserDoc, Workout } from '@/domain/types';
import { homeView } from '@/services/views';
import { ctxAt, docOf, profileOf, pushUps, workoutOn } from './build';
import { FIRST_DAY, idsOf, live, start, TZ } from './life';

const { makeRoom, shorten } = shortening;
const bytes = (doc: UserDoc) => new TextEncoder().encode(JSON.stringify(doc)).length;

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
    const old = withPast([done('a', '2026-12-01'), done('b', '2026-12-02'), done('c', '2027-02-28')]);
    const once = shorten(old, NOW);
    expect(once).not.toBe(old);
    expect(shorten(once, NOW)).toBe(once);
    const nobody = docOf(null);
    expect(shorten(nobody, NOW)).toBe(nobody);
  });
  it('keeps what was done for two months, because the month on the home page opens it', () => {
    const before = withPast([done('a', '2027-01-05'), done('b', '2027-02-28')]);
    expect(shorten(before, NOW)).toBe(before);
  });
  it('keeps of an old workout only its place in the streak, and the newest log of each move', () => {
    const doc = shorten(withPast([
      done('a', '2026-12-01'), done('b', '2026-12-02', { items: workoutOn('x', NOW).items.slice(0, 1) }), done('c', '2027-02-28'),
      workoutOn('d', '2026-12-03', { state: 'moved' }), workoutOn('e', '2026-12-04', { state: 'skipped', reason: 'no_slot' }),
      workoutOn('f', '2026-12-05', { state: 'skipped', reason: 'user_skipped' }),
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
    const before = withPast([done('a', '2026-12-01'), done('b', '2026-12-02', { items: [planned] }), workoutOn('now', '2027-03-01')], { calls: [call] });
    const facts = buildFacts(shorten(before, NOW), ctxAt(NOW), call);
    expect(facts).toEqual(buildFacts(before, ctxAt(NOW), call));
    expect(facts).toMatchObject({ last_status: 'done', last_summary: expect.stringContaining('plank') });
  });
  it('still knows that pain ended the last one', () => {
    const call: Call = { id: 'call', workoutId: 'now', kind: 'pre_workout', dueAt: NOW, state: 'scheduled', attempt: 1, origin: 'plan', events: [] };
    const past = withPast([done('a', '2026-12-01'), workoutOn('b', '2026-12-02', { state: 'skipped', reason: 'pain', doneAt: NOW }), workoutOn('now', '2027-03-01')], { calls: [call] });
    const before = { ...past, profile: { ...past.profile!, injuries: [{ id: 'i', area: 'knee' as const, since: '2026-12-02', cleared: true, source: 'log' as const }] } };
    expect(buildFacts(shorten(before, NOW), ctxAt(NOW), call)).toMatchObject({ last_status: 'stopped early' });
  });
  it('still has a target after a pain report takes back the only recent log', () => {
    const past = [done('a', '2026-12-01'), done('b', '2027-02-28')];
    const painful = (doc: UserDoc) => doc.workouts.map((workout) => (workout.id === 'b' ? { ...workout, reason: 'pain' as const } : workout));
    const push = EXERCISES.find(({ id }) => id === 'push_up')!;
    expect(targetFromLogs(painful(shorten(withPast(past), NOW)), push, 'knee')).toEqual(targetFromLogs(painful(withPast(past)), push, 'knee'));
  });
  it('drops the reps after two days, the set after two weeks, and never the last session of a mistake', () => {
    const sets = [pushUps('a', 10, { 'pushup.shallow': 7 }, { faultyReps: { 'pushup.shallow': 7 } }), pushUps('b', 10, {}), pushUps('c', 10, {}), pushUps('d', 10, {})];
    const mistake: Mistake = { id: 'm', exerciseId: 'push_up', fault: 'pushup.shallow', state: 'open', firstSeenAt: NOW, lastSeenAt: NOW,
      timesRaised: 0, baselineRate: 0.7, latestRate: 0.7, openedInWorkoutId: 'a', latestWorkoutId: 'a' };
    const before = withPast([done('a', '2026-12-01'), done('b', '2026-12-02'), done('c', '2027-02-25'), done('d', '2027-02-28')], { sets, mistakes: [mistake] });
    const doc = shorten(before, NOW);
    expect(doc.sets.map(({ workoutId, perRep }) => [workoutId, perRep.length])).toEqual([['a', 0], ['c', 0], ['d', 10]]);
    expect(insight(doc)).toEqual(insight(before));
    expect(sessionOf(doc.sets, 'a', 'push_up').faulty('pushup.shallow')).toBe(7);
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
    expect(bytes(shorten(before, NOW, { days: 7, logDays: 7, detailDays: 0, dropsStreaks: true }))).toBeGreaterThan(350_000);
    const more = { ...before, sets: [...before.sets, pushUps('now', 10, {})] };
    const full = makeRoom({ ...before }, before, NOW, true);
    expect(() => makeRoom({ ...full, sets: [...full.sets, ...more.sets.slice(-1)] }, full, NOW, false)).toThrow('TOO_LARGE');
    expect(makeRoom({ ...full, sets: full.sets.slice(1) }, full, NOW, false).sets).toHaveLength(999);
    const hurt = reportPain(full, ctxAt(NOW), { area: 'wrist', urgent: true, source: 'set' }).doc;
    expect(makeRoom(hurt, full, NOW, true).restUntil).toBeDefined();
  });
});
