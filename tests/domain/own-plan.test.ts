import { describe, expect, it } from 'vitest';
import { setConsent } from '@/domain/consent';
import { confirmLog } from '@/domain/log';
import { changeType, fillPlan, leftOutOfOwn, rebuildPlan, setOwnPlan } from '@/domain/plan';
import { reportPain } from '@/domain/safety';
import { applyDecision } from '@/domain/schedule';
import { shorten } from '@/domain/shorten';
import { nextAmount } from '@/domain/targets';
import type { Felt, PlanDay, Profile, UserDoc, Workout } from '@/domain/types';
import { ctxAt, docOf, injury, NOW, profileOf, weighing } from './build';

// Today is a Saturday, and Sunday is the rest day.
const DAYS: PlanDay[] = [
  { items: [{ exerciseId: 'squat', sets: 3, reps: 15 }, { exerciseId: 'push_up', sets: 3, reps: 12 }, { exerciseId: 'plank', sets: 2, holdSeconds: 40 }] },
  { items: [{ exerciseId: 'curl', sets: 4, reps: 9, weightKg: 7.5 }, { exerciseId: 'glute_bridge', sets: 3, reps: 14 }] },
  { items: [{ exerciseId: 'tree_pose', sets: 2, holdSeconds: 25 }, { exerciseId: 'cat_cow', sets: 2, reps: 9 }] },
];
const maayas = fillPlan(docOf(), ctxAt());
const own = (doc = maayas, days = DAYS) => setOwnPlan(doc, ctxAt(), days);
const withProfile = (doc: UserDoc, changes: Partial<Profile>): UserDoc =>
  rebuildPlan({ ...doc, profile: { ...doc.profile!, ...changes } }, ctxAt(), doc.profile);
const idsOf = ({ items }: Workout) => items.map(({ exerciseId }) => exerciseId);
const allIds = (doc: UserDoc) => doc.workouts.map(idsOf);
const inState = (doc: UserDoc, index: number, state: Workout['state']): UserDoc =>
  ({ ...doc, workouts: doc.workouts.map((workout, i) => (i === index ? { ...workout, state } : workout)) });
const turns = (doc: UserDoc) => doc.workouts.map(({ date, ownDay }) => [date.slice(-2), ownDay]);

describe('using the own plan', () => {
  it('takes its days in turn on the training days, with its numbers and our types', () => {
    const doc = own();
    expect(turns(doc)).toEqual([['26', 0], ['28', 1], ['29', 2], ['30', 0], ['31', 1], ['01', 2]]);
    expect(doc.ownPlan).toEqual({ days: DAYS, since: '2026-12-26' });
    expect(doc.workouts.slice(0, 3).map(({ type }) => type)).toEqual(['calisthenics', 'resistance', 'yoga']);
    expect(doc.workouts[0]!.items).toEqual([
      { exerciseId: 'squat', sets: 3, reps: 15, eachSide: false },
      { exerciseId: 'push_up', variant: 'knee', sets: 3, reps: 12, eachSide: false },
      { exerciseId: 'plank', sets: 2, holdSeconds: 40, eachSide: false },
    ]);
    expect(doc.workouts[1]!.items[0]).toMatchObject({ exerciseId: 'curl', weightKg: 7.5 });
    expect(doc.workouts.map(({ id, startAt }) => [id, startAt])).toEqual(maayas.workouts.map(({ id, startAt }) => [id, startAt]));
    expect(doc.calls).toEqual(maayas.calls);
  });
  it('goes on in turn when new days are filled', () => {
    const doc = fillPlan(own(), ctxAt('2026-12-28T02:35:00.000Z'));
    expect(turns(doc).slice(6)).toEqual([['02', 0]]);
    expect(turns(fillPlan(doc, ctxAt('2026-12-30T02:35:00.000Z'))).slice(7)).toEqual([['04', 1], ['05', 2]]);
  });
  it('starts with the first workout that can still change', () => {
    const doc = own(inState(maayas, 0, 'in_progress'));
    expect(doc.workouts[0]).toEqual(inState(maayas, 0, 'in_progress').workouts[0]);
    expect(turns(doc)).toEqual([['26', undefined], ['28', 0], ['29', 1], ['30', 2], ['31', 0], ['01', 1]]);
  });
  it('needs a profile, and one move the person may do now', () => {
    expect(() => own(docOf(null))).toThrow('PROFILE_NEEDED');
    expect(() => own(maayas, [{ items: [{ exerciseId: 'shoulder_press', sets: 3, reps: 10 }] }])).toThrow('INVALID_INPUT');
  });
});

describe('its numbers', () => {
  /** The first workout, of today, is done with these squats in each of its sets. */
  const train = (doc: UserDoc, reps: number, felt: Felt) => {
    const { id, items } = doc.workouts[0]!;
    const { sets } = items.find(({ exerciseId }) => exerciseId === 'squat')!;
    return confirmLog(inState(doc, 0, 'in_progress'), ctxAt('2026-12-26T14:30:00.000Z'), {
      workoutId: id, log: { entries: [{ exerciseId: 'squat', sets: Array.from({ length: sets }, () => ({ reps })) }], felt, source: 'typed' },
    }).doc;
  };
  const squats = (doc: UserDoc) => doc.workouts.slice(1).flatMap(({ items }) => items.filter(({ exerciseId }) => exerciseId === 'squat'))
    .map(({ sets, reps }) => `${sets}x${reps}`);
  const everyDay = [DAYS[0]!];
  const later = ctxAt('2026-12-26T15:00:00.000Z');
  // Today is changed to calisthenics, so that Maaya's plan has squats too.
  const withSquats = changeType(maayas, { workoutId: maayas.workouts[0]!.id, type: 'calisthenics' });

  it('are those of the paper, whatever was logged before', () => {
    const before = train(withSquats, 8, 'easy');
    expect(squats(setOwnPlan(before, later, everyDay))).toEqual(Array(5).fill('3x15'));
  });
  it.each<[Felt, number, string]>([['right', 15, '3x15'], ['hard', 15, '3x13'], ['right', 6, '3x13']])(
    'follow the first log of the plan: %s, %i reps', (felt, reps, expected) => {
      const doc = train(own(maayas, everyDay), reps, felt);
      expect(squats(doc)).toEqual(Array(5).fill(expected));
      // Also in a workout that is made or built anew after it.
      expect(squats(withProfile(doc, { equipment: [] }))).toEqual(Array(5).fill(expected));
      expect(squats(fillPlan(doc, ctxAt('2026-12-28T02:35:00.000Z'))).at(-1)).toBe(expected);
    });
  it('go up after "easy", up to our maximum', () => {
    expect(squats(train(own(maayas, everyDay), 15, 'easy'))).toEqual(Array(5).fill('3x17'));
  });
  it('do not follow a log of Maaya’s plan that comes after it', () => {
    const agreed = applyDecision(withSquats, ctxAt(), { workoutId: withSquats.workouts[0]!.id, decision: { action: 'confirm' } }).doc;
    expect(squats(train(own(agreed, everyDay), 4, 'hard'))).toEqual(Array(5).fill('3x15'));
  });
  it('start again with a new plan, also with the same one', () => {
    const doc = train(own(maayas, everyDay), 15, 'hard');
    expect(squats(setOwnPlan(doc, later, everyDay))).toEqual(Array(5).fill('3x15'));
  });
  it('make room for the numbers from before when the person goes back', () => {
    const before = train(withSquats, 8, 'easy');
    expect(squats(before).length).toBeGreaterThan(0);
    expect(new Set(squats(before))).toEqual(new Set(['2x10']));
    expect(setOwnPlan(setOwnPlan(before, later, everyDay), later, null)).toEqual(before);
  });
  it('stay when old workouts are shortened, also with a newer log outside the plan', () => {
    const log = (reps: number, at: string) => ({ entries: [{ exerciseId: 'squat', sets: [{ reps }] }], felt: 'right' as const, source: 'typed' as const, confirmedAt: at });
    const old = (id: string, date: string, reps: number, ownDay?: number): Workout => ({
      ...maayas.workouts[0]!, id, date, startAt: `${date}T13:30:00.000Z`, state: 'done', items: [{ exerciseId: 'squat', sets: 1, reps, eachSide: false }],
      log: log(reps, `${date}T14:00:00.000Z`), ...(ownDay !== undefined && { ownDay }),
    });
    const doc: UserDoc = { ...docOf(), ownPlan: { days: everyDay, since: '2026-09-01' },
      workouts: [old('own', '2026-09-02', 11, 0), old('other', '2026-09-04', 7), old('last', '2026-09-06', 9)] };
    const short = shorten(doc, NOW);
    expect(short).not.toBe(doc);
    expect(fillPlan(short, ctxAt()).workouts.at(-1)!.items[0]).toMatchObject({ exerciseId: 'squat', reps: 11 });
  });
});

describe('what is safe', () => {
  it('leaves out what loads an injured area, also when it is reported later, and brings it back once cleared', () => {
    const { doc } = reportPain(own(), ctxAt(), { area: 'knee', urgent: false, source: 'call' });
    expect(allIds(doc)).toEqual([['push_up', 'plank'], ['curl', 'glute_bridge'], expect.any(Array), ['push_up', 'plank'], ['curl', 'glute_bridge'], expect.any(Array)]);
    expect(doc.workouts[0]!.items[0]).toMatchObject({ variant: 'wall' });
    expect(leftOutOfOwn(doc, doc.profile!, doc.workouts[0]!)).toEqual([{ name: 'Squat', why: 'You told us your knee hurts' }]);
    // Both moves of the third day load the knee, so that day is Maaya's.
    expect(doc.workouts[2]).not.toHaveProperty('ownDay');
    expect(idsOf(doc.workouts[2]!).length).toBeGreaterThan(2);
    const cleared = withProfile(doc, { injuries: doc.profile!.injuries.map((item) => ({ ...item, cleared: true })) });
    expect(allIds(cleared)[0]).toEqual(['squat', 'push_up', 'plank']);
  });
  it('applies the rules on level, equipment and body weight', () => {
    const days = [{ items: ['reverse_lunge', 'curl', 'push_up'].map((exerciseId) => ({ exerciseId, sets: 2, reps: 8 })) }];
    const first = (changes: Partial<Profile>) => own(fillPlan(docOf(profileOf(changes)), ctxAt()), days).workouts[0]!;
    expect(idsOf(first({}))).toEqual(['curl', 'push_up']);
    expect(idsOf(first({ experience: 'regular' }))).toEqual(['reverse_lunge', 'curl', 'push_up']);
    expect(idsOf(first({ experience: 'regular', equipment: [], ...weighing(95) }))).toEqual(['push_up']);
    expect(first(weighing(95)).items.at(-1)).toMatchObject({ variant: 'wall' });
  });
  it('uses the new profile at once', () => {
    expect(allIds(withProfile(own(), { equipment: [] }))[1]).toEqual(['glute_bridge']);
    expect(withProfile(own(), { equipment: [] }).workouts[1]!.type).toBe('calisthenics');
    expect(turns(withProfile(own(), { restDays: [1, 7] }))).toEqual([['26', 0], ['28', 1], ['29', 1], ['30', 2], ['31', 0], ['01', 1]]);
  });
  it('never makes a high number smaller for "easy", or a low one bigger for "hard"', () => {
    const move = { step: 2, min: 4, max: 20 };
    expect(nextAmount(move, { sets: 1, amount: 40 }, [40], 'easy')).toBe(40);
    expect(nextAmount(move, { sets: 1, amount: 2 }, [2], 'hard')).toBe(2);
  });
});

describe('a day that an injury empties', () => {
  // A wrist takes the push-ups, so every second day is empty.
  const days: PlanDay[] = [{ items: [{ exerciseId: 'push_up', sets: 3, reps: 8 }] }, { items: [{ exerciseId: 'squat', sets: 3, reps: 12 }] }];
  // Without a rest day, and with a goal whose own strength days fall on the empty ones.
  const start = fillPlan(docOf(profileOf({ goals: ['strength'], restDays: [] })), ctxAt());
  const doc = own(start, days);
  const hurt = withProfile(doc, { injuries: [injury('wrist')] });
  const heal = (from: UserDoc) => withProfile(from, { injuries: [injury('wrist', true)] });
  const emptied = [0, 2, 4, 6];

  it('is yoga beside a strength day of the own plan, also when that one is added later', () => {
    expect(turns(hurt).map(([, day]) => day)).toEqual([undefined, 1, undefined, 1, undefined, 1, undefined]);
    expect(start.workouts.map(({ type }) => type)).toEqual(['calisthenics', 'yoga', 'calisthenics', 'yoga', 'resistance', 'yoga', 'calisthenics']);
    expect(emptied.map((index) => hurt.workouts[index]!.type)).toEqual(['yoga', 'yoga', 'yoga', 'yoga']);
    let later = hurt;
    for (let day = 27; day <= 31; day++) later = fillPlan(later, ctxAt(`2026-12-${day}T03:30:00.000Z`));
    const strength = later.workouts.filter(({ type, ownDay }) => type !== 'yoga' && ownDay === undefined).map(({ date }) => date);
    const besides = later.workouts.filter(({ type, ownDay, date }) => type !== 'yoga' && ownDay !== undefined
      && strength.some((other) => Math.abs(Date.parse(other) - Date.parse(date)) === 86_400_000));
    expect(besides).toEqual([]);
    expect(later.workouts.length).toBeGreaterThan(hurt.workouts.length);
  });
  it('comes back when the injury ends', () => {
    expect(heal(hurt).workouts).toEqual(doc.workouts);
    expect(heal(hurt).ownPlan).toEqual(doc.ownPlan);
  });
  it.each<[string, (doc: UserDoc, index: number) => UserDoc]>([
    ['agreed to', (from, index) => inState(from, index, 'confirmed')],
    ['began', (from, index) => inState(from, index, 'in_progress')],
    ['changed', (from, index) => changeType(from, { workoutId: from.workouts[index]!.id, type: 'resistance' })],
  ])('stays as it is when the person %s it meanwhile', (_, act) => {
    for (const index of emptied) {
      const chosen = act(hurt, index);
      const healed = heal(chosen);
      expect(healed.workouts[index]).toMatchObject({ type: chosen.workouts[index]!.type, state: chosen.workouts[index]!.state });
      expect(healed.workouts[index]).not.toHaveProperty('ownDay');
      const others = emptied.filter((other) => other !== index);
      expect(others.map((other) => healed.workouts[other]!.ownDay)).toEqual([0, 0, 0]);
    }
  });
  it('goes with the own plan', () => {
    expect(setOwnPlan(hurt, ctxAt(), null).workouts).toEqual(withProfile(start, { injuries: [injury('wrist')] }).workouts);
  });
});

describe('a confirmed workout', () => {
  const confirm = (doc: UserDoc) =>
    applyDecision(doc, ctxAt(), { workoutId: doc.workouts[0]!.id, decision: { action: 'confirm' } }).doc;
  it('keeps its time and moves when a plan comes, changes or goes', () => {
    const agreed = confirm(maayas);
    expect(own(agreed).workouts[0]).toEqual(agreed.workouts[0]);
    expect(turns(own(agreed))[1]).toEqual(['28', 0]);
    const ownAgreed = confirm(own());
    expect(own(ownAgreed, [DAYS[2]!]).workouts[0]).toEqual(ownAgreed.workouts[0]);
    expect(setOwnPlan(ownAgreed, ctxAt(), null).workouts[0]).toEqual(ownAgreed.workouts[0]);
  });
  it.each<[string, (doc: UserDoc) => UserDoc]>([
    ['the same plan', (doc) => doc], ['another plan', (doc) => own(doc, [DAYS[1]!])], ['Maaya’s plan', (doc) => setOwnPlan(doc, ctxAt(), null)],
  ])('still loses what hurts, under %s', (_, change) => {
    const agreed = change(confirm(own()));
    const { doc } = reportPain(agreed, ctxAt(), { area: 'knee', urgent: false, source: 'call' });
    expect(doc.workouts[0]).toMatchObject({ state: 'confirmed', startAt: agreed.workouts[0]!.startAt });
    expect(doc.workouts[0]!.items).toEqual([{ ...agreed.workouts[0]!.items[1], variant: 'wall' }, agreed.workouts[0]!.items[2]]);
  });
  it('does not get harder with a new level', () => {
    expect(withProfile(confirm(own()), { experience: 'regular' }).workouts[0]!.items[1]).toMatchObject({ variant: 'knee' });
  });
});

describe('a choice of the person', () => {
  it('moves a workout together with its moves', () => {
    const doc = own();
    const moved = applyDecision(doc, ctxAt(), { workoutId: doc.workouts[0]!.id, decision: { action: 'move', to: { day: 'tomorrow' } } }).doc;
    const copy = moved.workouts.at(-1)!;
    expect(copy).toMatchObject({ date: '2026-12-27', ownDay: 0 });
    const { doc: hurt } = reportPain(moved, ctxAt(), { area: 'wrist', urgent: false, source: 'call' });
    expect(idsOf(hurt.workouts.find(({ id }) => id === copy.id)!)).toEqual(['squat', 'plank']);
  });
  it('keeps the type they chose for one workout', () => {
    const chosen = changeType(maayas, { workoutId: maayas.workouts[1]!.id, type: 'yoga' }).workouts[1]!;
    const typed = changeType(own(), { workoutId: maayas.workouts[1]!.id, type: 'yoga' });
    expect(typed.workouts[1]).toEqual(chosen);
    expect(withProfile(typed, { injuries: [injury('neck')] }).workouts[1]).toMatchObject({ type: 'yoga' });
  });
});

describe('another main goal', () => {
  it('leaves the turn and the moves of the own plan', () => {
    const doc = own();
    expect(allIds(withProfile(doc, { goals: ['mobility'] }))).toEqual(allIds(doc));
    expect(turns(withProfile(doc, { goals: ['mobility'] }))).toEqual(turns(doc));
  });
  it('leaves the type that the person chose for a day', () => {
    const doc = own();
    const chosen = changeType(doc, { workoutId: doc.workouts[3]!.id, type: 'yoga' });
    expect(withProfile(chosen, { goals: ['mobility'] }).workouts[3]).toEqual(chosen.workouts[3]);
  });
});

describe('going back', () => {
  it('puts no strength day of Maaya’s beside one that was agreed', () => {
    const doc = inState(own(maayas, [DAYS[0]!]), 1, 'confirmed');
    const agreed = doc.workouts[1]!;
    const back = setOwnPlan(doc, ctxAt(), null);
    const beside = back.workouts.filter(({ date }) => Math.abs(Date.parse(date) - Date.parse(agreed.date)) === 86_400_000);
    expect(agreed.type).toBe('calisthenics');
    expect(beside.length).toBeGreaterThan(0);
    expect(beside.map(({ type }) => type)).toEqual(beside.map(() => 'yoga'));
  });
  it('puts no strength day beside one whose type the person chose', () => {
    const doc = own();
    const back = setOwnPlan(changeType(doc, { workoutId: doc.workouts[2]!.id, type: 'resistance' }), ctxAt(), null);
    expect(back.workouts.slice(1, 4).map(({ type }) => type)).toEqual(['yoga', 'resistance', 'yoga']);
  });
  it('gives every planned workout Maaya’s moves again', () => {
    const doc = setOwnPlan(own(), ctxAt(), null);
    expect(doc).toEqual(maayas);
    expect(doc).not.toHaveProperty('ownPlan');
  });
  it('changes nothing when there is no own plan', () => {
    expect(setOwnPlan(maayas, ctxAt(), null)).toBe(maayas);
  });
});

it('gives no calls to somebody who did not agree to them', () => {
  const doc = own(fillPlan(setConsent(docOf(), ctxAt(), { kind: 'calls', granted: false }), ctxAt()));
  expect(doc.calls).toEqual([]);
  expect(doc.createdAt).toBe(NOW);
});
