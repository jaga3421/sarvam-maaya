import { describe, expect, it } from 'vitest';
import { changeType, fillPlan, leftOut, pickMoves, rebuildPlan, setOwnPlan, typeFor } from '@/domain/plan';
import { addDays, localDate, weekday } from '@/domain/time';
import type { BodyArea, Equipment, Goal, PlannedMove, Profile, UserDoc, Weekday } from '@/domain/types';
import { ctxAt, docOf, injury, NOW, profileOf, weighing } from './build';

const MONDAY = '2026-12-28';
const say = (item: PlannedMove) =>
  `${item.exerciseId}${item.variant ? ` ${item.variant}` : ''} ${item.sets}x${item.reps ?? `${item.holdSeconds}s`}${item.eachSide ? ' each' : ''}`;
const movesOn = (profile: Profile, date: string) => pickMoves(profile, typeFor(profile, date)).map(say);

const NEW_MON = ['push_up knee 2x6', 'squat 2x8', 'glute_bridge 2x10', 'plank 2x15s'];
const NEW_WED = ['goblet_squat 2x8', 'bent_over_row 2x8', 'floor_press 2x8', 'curl 2x8'];
const NEW_TUE = ['cat_cow 2x8', 'downward_dog 2x15s', 'warrior_2 1x20s each', 'tree_pose 1x15s each'];

describe('the worked people', () => {
  it.each<[string, Partial<Profile>, string[], string[], string[]]>([
    ['new', {}, NEW_MON, NEW_WED, NEW_TUE],
    ['new, dumbbells removed', { equipment: ['mat'] }, NEW_MON, NEW_MON, NEW_TUE],
    ['new, weight not told', { measurements: [] }, ['push_up wall 2x6', ...NEW_MON.slice(1)], NEW_WED, NEW_TUE],
    ['new, 95 kg', weighing(95), ['push_up wall 2x6', ...NEW_MON.slice(1)], NEW_WED, NEW_TUE],
    ['returning', { experience: 'returning' },
      ['push_up knee 3x8', 'squat 3x10', 'glute_bridge 3x10', 'plank 3x20s'],
      ['goblet_squat 3x8', 'bent_over_row 3x10', 'floor_press 3x8', 'curl 3x10'],
      ['cat_cow 2x10', 'downward_dog 2x20s', 'warrior_2 2x20s each', 'tree_pose 2x20s each']],
    ['regular', { experience: 'regular' },
      ['push_up full 3x10', 'squat 3x12', 'glute_bridge 3x12', 'plank 3x30s', 'reverse_lunge 3x8 each'],
      ['goblet_squat 3x12', 'bent_over_row 3x12', 'floor_press 3x10', 'curl 3x12', 'shoulder_press 3x10'],
      ['cat_cow 2x12', 'downward_dog 3x30s', 'warrior_2 2x30s each', 'tree_pose 2x30s each', 'childs_pose 2x45s']],
    ['new, knee injury', { injuries: [injury('knee')] },
      ['push_up wall 2x6', 'glute_bridge 2x10', 'plank 2x15s', 'downward_dog 2x15s'],
      ['bent_over_row 2x8', 'floor_press 2x8', 'curl 2x8', 'glute_bridge 2x10'],
      ['downward_dog 2x15s', 'glute_bridge 2x10', 'plank 2x15s']],
    ['new, wrist injury', { injuries: [injury('wrist')] },
      ['plank 2x15s', 'squat 2x8', 'glute_bridge 2x10', 'tree_pose 1x15s each'],
      ['goblet_squat 2x8', 'bent_over_row 2x8', 'glute_bridge 2x10', 'tree_pose 1x15s each'],
      ['childs_pose 1x30s', 'warrior_2 1x20s each', 'tree_pose 1x15s each', 'glute_bridge 2x10']],
  ])('%s', (_, changes, monday, wednesday, others) => {
    const profile = profileOf(changes);
    expect(movesOn(profile, MONDAY)).toEqual(monday);
    expect(movesOn(profile, '2026-12-30')).toEqual(wednesday);
    for (const date of ['2026-12-29', '2026-12-31', '2027-01-02']) expect(movesOn(profile, date)).toEqual(others);
  });
  it('puts the owned weight on resistance moves only', () => {
    const items = pickMoves(profileOf({ loadKg: 3, injuries: [injury('wrist')] }), 'resistance');
    expect(items.map((item) => item.weightKg)).toEqual([3, 3, undefined, undefined]);
  });
  it('gives no reverse lunge at 90 kg, and a cleared injury blocks nothing', () => {
    expect(movesOn(profileOf({ experience: 'regular', ...weighing(90) }), MONDAY).at(-1)).toBe('tree_pose 2x30s each');
    expect(movesOn(profileOf({ injuries: [injury('knee', true), injury('other')] }), MONDAY)).toEqual(NEW_MON);
  });
});

/** Written out by hand, and not read from the library: what nobody should do when this hurts. */
const UNSAFE: Record<Exclude<BodyArea, 'other'>, string[]> = {
  neck: ['cat_cow', 'shoulder_press', 'lat_pulldown'],
  shoulder: ['push_up', 'plank', 'warrior_2', 'downward_dog', 'shoulder_press', 'bent_over_row', 'floor_press', 'seated_row', 'machine_chest_press', 'lat_pulldown'],
  elbow: ['push_up', 'plank', 'curl', 'shoulder_press', 'floor_press', 'seated_row', 'machine_chest_press', 'lat_pulldown'],
  wrist: ['push_up', 'downward_dog', 'cat_cow', 'curl', 'shoulder_press', 'floor_press', 'machine_chest_press', 'lat_pulldown'],
  back: ['glute_bridge', 'plank', 'bent_over_row', 'goblet_squat', 'leg_press', 'seated_row'],
  hip: ['squat', 'glute_bridge', 'reverse_lunge', 'warrior_2', 'goblet_squat', 'leg_press', 'leg_curl'],
  knee: ['squat', 'reverse_lunge', 'warrior_2', 'tree_pose', 'cat_cow', 'childs_pose', 'goblet_squat', 'push_up knee', 'leg_press', 'leg_curl'],
  ankle: ['squat', 'reverse_lunge', 'warrior_2', 'tree_pose', 'goblet_squat', 'leg_press', 'leg_curl'],
};
describe.each(Object.keys(UNSAFE) as (keyof typeof UNSAFE)[])('with a painful %s', (area) => {
  const kits: Equipment[][] = [[], ['mat', 'dumbbells'], ['band'], ['bottles_backpack', 'chair'], ['gym'], ['gym', 'dumbbells']];
  it.each(['new', 'returning', 'regular'] as const)('someone %s gets no move that loads it, whatever the type and the equipment', (experience) => {
    for (const type of ['calisthenics', 'yoga', 'resistance'] as const) for (const equipment of kits) for (const weightKg of [64, 95]) {
      const items = pickMoves(profileOf({ experience, equipment, injuries: [injury(area)], ...weighing(weightKg) }), type);
      expect(items.length).toBeGreaterThan(0);
      const names = items.flatMap(({ exerciseId, variant }) => [exerciseId, `${exerciseId} ${variant}`]);
      expect(names.filter((name) => UNSAFE[area].includes(name)), `${type} ${equipment}`).toEqual([]);
      expect(names).not.toEqual(expect.arrayContaining(['squat', 'goblet_squat']));
      expect(names).not.toEqual(expect.arrayContaining(['squat', 'leg_press']));
    }
  });
});

describe('a changed type', () => {
  const doc = fillPlan(docOf(), ctxAt());
  const change = (from: UserDoc, index: number, type: 'yoga' | 'resistance') => changeType(from, { workoutId: from.workouts[index]!.id, type });
  const easy = doc.workouts.findIndex(({ type }) => type === 'yoga');
  it('makes the day after a strength day the easy one, and no other', () => {
    const types = change(doc, easy, 'resistance').workouts.map(({ type }) => type);
    const expected = doc.workouts.map(({ type }) => type);
    expect(expected[easy + 1]).not.toBe('yoga');
    expected.splice(easy, 2, 'resistance', 'yoga');
    expect(types).toEqual(expected);
  });
  it('leaves what the person agreed to, and changes nothing else for yoga', () => {
    const agreed = { ...doc, workouts: doc.workouts.map((item, i) => (i === easy + 1 ? { ...item, state: 'confirmed' as const } : item)) };
    expect(change(agreed, easy, 'resistance').workouts[easy + 1]).toEqual(agreed.workouts[easy + 1]);
    const strong = doc.workouts.findIndex(({ type }) => type !== 'yoga');
    expect(change(doc, strong, 'yoga').workouts.filter((_, i) => i !== strong)).toEqual(doc.workouts.filter((_, i) => i !== strong));
  });
});

describe('in a gym', () => {
  const gym = (changes: Partial<Profile> = {}) => profileOf({ equipment: ['gym'], ...changes });
  it('has the machines on a day with weights, and the other days as before', () => {
    expect(pickMoves(gym(), 'resistance').map(say)).toEqual(['leg_press 2x8', 'seated_row 2x8', 'machine_chest_press 2x8', 'lat_pulldown 2x8']);
    expect(pickMoves(gym({ experience: 'regular' }), 'resistance').map(say).at(-1)).toBe('leg_curl 3x10');
    for (const type of ['calisthenics', 'yoga'] as const) expect(pickMoves(gym(), type)).toEqual(pickMoves(profileOf(), type));
  });
  it('begins with the machines for somebody who wants to get stronger, on the first day and in each week', () => {
    const week = Array.from({ length: 7 }, (_, i) => addDays('2027-01-04', i));
    expect(week.map((date) => typeFor(gym(), date)).slice(0, 5)).toEqual(['resistance', 'yoga', 'calisthenics', 'yoga', 'resistance']);
    expect(week.map((date) => typeFor(profileOf(), date)).slice(0, 5)).toEqual(['calisthenics', 'yoga', 'resistance', 'yoga', 'calisthenics']);
    for (const first of week.slice(0, 6)) {
      const doc = fillPlan(docOf(gym()), ctxAt(`${first}T04:00:00.000Z`));
      expect(doc.workouts[0]).toMatchObject({ date: first, type: 'resistance' });
    }
    for (const goal of ['stamina', 'mobility', 'habit'] as Goal[]) {
      expect(week.map((date) => typeFor(gym({ goals: [goal] }), date))).toEqual(week.map((date) => typeFor(profileOf({ goals: [goal] }), date)));
    }
  });
  it('gives the days from tomorrow on their type again for somebody who starts with a gym later', () => {
    const before = fillPlan(docOf(), ctxAt());
    const after = rebuildPlan({ ...before, profile: gym() }, ctxAt(), before.profile);
    expect(after.workouts[0]!.type).toBe(before.workouts[0]!.type);
    const strong = after.workouts.filter(({ type }) => type !== 'yoga').map(({ date }) => date);
    for (const date of strong) expect(strong).not.toContain(addDays(date, 1));
    expect(after.workouts.find(({ date }) => date === MONDAY)?.type).toBe('resistance');
  });
  it('knows no weight, also when somebody told one before', () => {
    for (const { weightKg } of pickMoves(gym({ equipment: ['gym', 'dumbbells'], loadKg: 5, injuries: [injury('knee')] }), 'resistance')) expect(weightKg).toBeUndefined();
  });
  it('falls back to what does not hurt', () => {
    expect(pickMoves(gym({ injuries: [injury('shoulder')] }), 'resistance').map(({ exerciseId }) => exerciseId)).toEqual(['leg_press', 'curl', 'glute_bridge', 'cat_cow']);
  });
  it('is not missed by somebody without one', () => {
    expect(leftOut(profileOf({ equipment: [] })).filter(({ why }) => /gym/.test(why))).toEqual([]);
    expect(leftOut(gym({ injuries: [injury('knee')] }), 'resistance').map(({ name }) => name)).toEqual(expect.arrayContaining(['Leg press', 'Leg curl']));
  });
});

describe('typeFor', () => {
  const week = (changes: Partial<Profile>) => Array.from({ length: 7 }, (_, i) => addDays(MONDAY, i))
    .filter((date) => !(changes.restDays ?? [7]).includes(weekday(date)))
    .map((date) => typeFor(profileOf(changes), date)[0]).join('');
  it.each<[Goal, string]>([['strength', 'cyrycy'], ['stamina', 'cycyry'], ['mobility', 'ycyryc'], ['habit', 'cyrycy']])(
    '%s', (goal, order) => expect(week({ goals: [goal] })).toBe(order));
  it('never puts two strength days beside each other, also from Sunday to Monday, for every goal and all rest days', () => {
    for (const goal of ['strength', 'stamina', 'mobility', 'habit'] as Goal[]) for (let set = 0; set < 127; set++) {
      const restDays = ([1, 2, 3, 4, 5, 6, 7] as Weekday[]).filter((day) => set & (1 << (day - 1)));
      for (const equipment of [['dumbbells'], []] as Equipment[][]) {
        const profile = profileOf({ goals: [goal], restDays, equipment });
        // Two weeks, so that the step to the next Monday is in it.
        const isStrength = Array.from({ length: 14 }, (_, i) => addDays(MONDAY, i))
          .map((date) => !restDays.includes(weekday(date)) && typeFor(profile, date) !== 'yoga');
        const together = isStrength.filter((now, i) => now && isStrength[i + 1]);
        expect(together, `${goal}, rest on ${restDays}`).toEqual([]);
      }
    }
  });
  it('gives strength on the first day after a rest day, and the type that waited', () => {
    expect(week({ restDays: [1, 3] })).toBe('crycy');
    expect(week({ restDays: [2, 4, 6, 7] })).toBe('crc');
    expect(week({ restDays: [] })).toBe('cyrycyy');
  });
  it('uses calisthenics when there is nothing to lift', () => {
    expect(week({ goals: ['habit'], equipment: ['mat', 'chair'] })).toBe('cycycy');
    expect(week({ goals: ['habit'], equipment: ['band'] })).toBe('cyrycy');
  });
});

const EVERYWHERE = (['neck', 'shoulder', 'elbow', 'wrist', 'back', 'hip', 'knee', 'ankle'] as BodyArea[]).map((area) => injury(area));
const active = (doc: UserDoc) => doc.workouts.filter((workout) => ['planned', 'confirmed'].includes(workout.state));

describe('fillPlan', () => {
  const doc = fillPlan(docOf(), ctxAt());
  it('plans seven days without the rest day', () => {
    expect(doc.workouts.map((workout) => workout.date)).toEqual(
      ['2026-12-26', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']);
    expect(doc.workouts[0]).toMatchObject({ startAt: '2026-12-26T13:30:00.000Z', state: 'planned', type: 'calisthenics', virtualPt: true });
    expect(doc.workouts.map(({ type }) => type[0]).join('')).toBe('ccyryc');
    expect(doc.workouts[1].virtualPt).toBe(true);
  });
  it('begins with the main type of the goal on any day, and never has two strength days beside each other', () => {
    const goals: [Goal, string][] = [['strength', 'calisthenics'], ['stamina', 'calisthenics'], ['mobility', 'yoga'], ['habit', 'calisthenics']];
    for (const [goal, main] of goals) for (let ahead = 0; ahead < 7; ahead++) for (const restDays of [[], [7], [1], [3, 6]] as Weekday[][]) {
      for (const hour of ['03', '16']) {   // before the start of today, and after it
        const now = `${addDays(MONDAY, ahead)}T${hour}:00:00.000Z`;
        const profile = profileOf({ goals: [goal], restDays });
        let plan = fillPlan(docOf(profile), ctxAt(now));
        expect(plan.workouts[0]!.type, `${goal}, day ${ahead}, rest on ${restDays}`).toBe(main);
        for (let day = 1; day < 9; day++) plan = fillPlan(plan, ctxAt(`${addDays(MONDAY, ahead + day)}T03:00:00.000Z`));
        const strength = plan.workouts.filter(({ type }) => type !== 'yoga').map(({ date }) => date);
        expect(strength.filter((date) => strength.includes(addDays(date, 1))), `${goal}, day ${ahead}, rest on ${restDays}`).toEqual([]);
        // A day that gets free before the first workout is no second strength day either.
        const early = rebuildPlan({ ...fillPlan(docOf(profile), ctxAt(now)), profile: { ...profile, workoutTime: '23:00' } }, ctxAt(now), profile);
        const days = early.workouts.filter(({ type }) => type !== 'yoga').map(({ date }) => date);
        expect(days.filter((date) => days.includes(addDays(date, 1)))).toEqual([]);
      }
    }
  });
  it('gives the first workout its type also when other rest days come, and when the own plan goes again', () => {
    const [was, now] = [profileOf(), '2026-12-30T16:00:00.000Z'];   // Wednesday evening, so Thursday is the first day
    const start = fillPlan(docOf(was), ctxAt(now));
    expect(start.workouts.map(({ type }) => type[0]).join('')).toBe('cyrcy');
    const next = rebuildPlan({ ...start, profile: profileOf({ restDays: [6] }) }, ctxAt(now), was);
    expect(next.workouts.find(({ date }) => date === '2026-12-31')!.type).toBe('calisthenics');
    const own = setOwnPlan(start, ctxAt(now), [{ items: [{ exerciseId: 'squat', sets: 3, reps: 12 }] }]);
    expect(setOwnPlan(own, ctxAt(now), null).workouts.map(({ type }) => type)).toEqual(start.workouts.map(({ type }) => type));
  });
  it('adds the calls whose time is still ahead', () => {
    const due = (index: number) => doc.calls.filter((call) => call.workoutId === doc.workouts[index].id).map((call) => [call.kind, call.dueAt]);
    expect(due(0)).toEqual([['reminder', '2026-12-26T13:00:00.000Z'], ['post_workout', '2026-12-26T14:30:00.000Z']]);
    expect(due(1)).toEqual([
      ['pre_workout', '2026-12-28T02:30:00.000Z'], ['reminder', '2026-12-28T13:00:00.000Z'], ['post_workout', '2026-12-28T14:30:00.000Z']]);
  });
  it('calls 15 minutes before the start when that is earlier than the call time', () => {
    const early = fillPlan(docOf(profileOf({ workoutTime: '07:00' })), ctxAt());
    expect(early.calls[0]).toMatchObject({ kind: 'pre_workout', dueAt: '2026-12-28T01:15:00.000Z' });
  });
  it('changes nothing the second time, nor without a profile', () => {
    expect(fillPlan(doc, ctxAt())).toBe(doc);
    const empty = docOf(null);
    expect(fillPlan(empty, ctxAt())).toBe(empty);
  });
  it('skips today once its start has passed, and any day that has a closed workout', () => {
    expect(fillPlan(docOf(), ctxAt('2026-12-26T13:30:00.000Z')).workouts[0].date).toBe(MONDAY);
    const closed = { ...doc, workouts: [{ ...doc.workouts[1], state: 'skipped' as const }] };
    expect(fillPlan(closed, ctxAt()).workouts.filter((workout) => workout.date === MONDAY)).toHaveLength(1);
  });
  it('makes no calls without consent', () => {
    expect(fillPlan(docOf(profileOf(), { consents: {} }), ctxAt()).calls).toEqual([]);
  });
  it('ends with no workout, and no error, when injuries block everything', () => {
    expect(fillPlan(docOf(profileOf({ injuries: EVERYWHERE })), ctxAt()).workouts).toEqual([]);
  });
});

describe('rebuildPlan', () => {
  const before = profileOf();
  const doc = fillPlan(docOf(before), ctxAt());
  const rebuild = (changes: Partial<Profile>, from = doc, now = NOW) =>
    rebuildPlan({ ...from, profile: profileOf(changes) }, ctxAt(now), before);

  it('keeps IDs and types, and drops blocked moves', () => {
    const next = rebuild({ injuries: [injury('knee')] });
    expect(next.workouts.map(({ id, type, startAt }) => [id, type, startAt])).toEqual(
      doc.workouts.map(({ id, type, startAt }) => [id, type, startAt]));
    expect(next.workouts[1].items.map(say)).toEqual(['push_up wall 2x6', 'glute_bridge 2x10', 'plank 2x15s', 'downward_dog 2x15s']);
    expect(next.calls).toEqual(doc.calls);
  });
  it('turns resistance into calisthenics when the equipment is gone', () => {
    const next = rebuild({ equipment: ['mat'] });
    expect(next.workouts[3]).toMatchObject({ id: doc.workouts[3].id, type: 'calisthenics' });
    expect(next.workouts[3].items.map(say)).toEqual(NEW_MON);
  });
  it('skips a new rest day, cancels its calls, and fills a day that is free again', () => {
    const next = rebuild({ restDays: [1] });
    const monday = next.workouts.find((workout) => workout.date === MONDAY)!;
    expect(monday).toMatchObject({ state: 'skipped', reason: 'no_slot' });
    expect(next.calls.filter((call) => call.workoutId === monday.id).map((call) => call.state)).toEqual(['cancelled', 'cancelled', 'cancelled']);
    expect(next.workouts.some((workout) => workout.date === '2026-12-27' && workout.state === 'planned')).toBe(true);
  });
  it('gives planned workouts their type again after new rest days, so that no strength days meet, also over Sunday', () => {
    const sets = Array.from({ length: 127 }, (_, set) => ([1, 2, 3, 4, 5, 6, 7] as Weekday[]).filter((day) => set & (1 << (day - 1))));
    // On a Monday the seven days end with Sunday. On a Thursday they go over it.
    for (const now of ['2026-12-28T15:00:00.000Z', '2026-12-31T15:00:00.000Z']) for (const goal of ['strength', 'habit'] as Goal[]) {
      for (const old of [[], [1], [7], [2, 4, 6]] as Weekday[][]) for (const restDays of sets) {
        const was = profileOf({ goals: [goal], restDays: old });
        // The start of today has passed, so every workout here is from tomorrow on.
        const start = fillPlan(docOf(was), ctxAt(now));
        const next = rebuildPlan({ ...start, profile: profileOf({ goals: [goal], restDays }) }, ctxAt(now), was);
        const strength = active(next).filter(({ type }) => type !== 'yoga').map(({ date }) => date);
        expect(strength.filter((date) => strength.includes(addDays(date, 1))), `${goal}: ${old} to ${restDays}`).toEqual([]);
      }
    }
  }, 20_000);   // about 2,000 plans, which a busy machine does not finish in the usual 5 seconds
  it('gives planned workouts their type again after another main goal, so that no strength days meet, also beside a confirmed one', () => {
    const goals: Goal[] = ['strength', 'stamina', 'mobility', 'habit'];
    const sets = Array.from({ length: 127 }, (_, set) => ([1, 2, 3, 4, 5, 6, 7] as Weekday[]).filter((day) => set & (1 << (day - 1))));
    // From a Monday and from a Thursday in turn, because every plan more makes a busy machine slower.
    for (const [index, restDays] of sets.entries()) for (const old of goals) {
      const now = index % 2 === 0 ? '2026-12-28T15:00:00.000Z' : '2026-12-31T15:00:00.000Z';
      const was = profileOf({ goals: [old], restDays });
      const start = fillPlan(docOf(was), ctxAt(now));
      for (const goal of goals) for (const agreed of goal === old ? [] : [-1, 0, 2]) {
        const doc = { ...start, workouts: start.workouts.map((workout, i) => i === agreed ? { ...workout, state: 'confirmed' as const } : workout) };
        let next = rebuildPlan({ ...doc, profile: profileOf({ goals: [goal], restDays }) }, ctxAt(now), was);
        expect(next.workouts[agreed]).toEqual(doc.workouts[agreed]);
        // The days that are added later must fit too: they follow the new goal.
        next = fillPlan(next, ctxAt(new Date(Date.parse(now) + 4 * 86_400_000).toISOString()));
        const strength = active(next).filter(({ type }) => type !== 'yoga').map(({ date }) => date);
        expect(strength.filter((date) => strength.includes(addDays(date, 1))), `${old} to ${goal}, rest ${restDays}, agreed ${agreed}`).toEqual([]);
      }
    }
  }, 60_000);
  it('puts no yoga beside a day whose workout has moved away, or was closed by a new rest day', () => {
    const was = profileOf({ goals: ['strength'], restDays: [] });
    const start = fillPlan(docOf(was), ctxAt(NOW));
    const withMonday = (state: 'planned' | 'confirmed' | 'moved') =>
      ({ ...start, workouts: start.workouts.map((workout) => (workout.date === MONDAY ? { ...workout, state } : workout)) });
    const tuesday = (doc: UserDoc) => doc.workouts.find(({ date }) => date === '2026-12-29')!.type;
    expect(start.workouts.find(({ date }) => date === MONDAY)!.type).toBe('calisthenics');

    const goal = profileOf({ goals: ['mobility'], restDays: [] });
    expect(tuesday(rebuildPlan({ ...withMonday('confirmed'), profile: goal }, ctxAt(NOW), was))).toBe('yoga');
    expect(tuesday(rebuildPlan({ ...withMonday('moved'), profile: goal }, ctxAt(NOW), was))).toBe('calisthenics');

    const noMonday = profileOf({ goals: ['strength'], restDays: [1] });
    const closed = rebuildPlan({ ...withMonday('confirmed'), profile: noMonday }, ctxAt(NOW), was);
    expect(closed.workouts.find(({ date }) => date === MONDAY)).toMatchObject({ state: 'skipped', reason: 'no_slot' });
    expect(tuesday(closed)).toBe('calisthenics');
  });
  it('changes no type when only another goal behind the main one changes', () => {
    const was = profileOf({ goals: ['habit'] });
    const start = fillPlan(docOf(was), ctxAt(NOW));
    const chosen = { ...start, workouts: start.workouts.map((workout) => ({ ...workout, type: 'yoga' as const })) };
    const next = rebuildPlan({ ...chosen, profile: profileOf({ goals: ['habit', 'strength'] }) }, ctxAt(NOW), was);
    expect(new Set(active(next).map(({ type }) => type))).toEqual(new Set(['yoga']));
  });
  it('keeps the type of today and of a confirmed workout after new rest days, and every type without them', () => {
    // Saturday today, and Monday agreed. Both would get another type if they were planned anew.
    const other = { ...doc, workouts: doc.workouts.map((workout, i) => i === 0 ? { ...workout, type: 'resistance' as const }
      : i === 1 ? { ...workout, type: 'yoga' as const, state: 'confirmed' as const } : workout) };
    const types = (from: UserDoc) => Object.fromEntries(active(from).map(({ date, type }) => [date, type[0]]));
    expect(types(rebuild({ restDays: [2] }, other))).toEqual(
      { '2026-12-26': 'r', '2026-12-27': 'y', '2026-12-28': 'y', '2026-12-30': 'r', '2026-12-31': 'y', '2027-01-01': 'c' });
    const chosen = { ...doc, workouts: doc.workouts.map((workout) => ({ ...workout, type: 'yoga' as const })) };
    expect(Object.values(types(rebuild({ workoutTime: '20:00', restDays: [7] }, chosen)))).toEqual(Array(6).fill('y'));
  });
  it('keeps a workout the user put on a rest day, at the time they chose', () => {
    const chosen = { ...doc, workouts: doc.workouts.map((workout, i) =>
      i === 0 ? { ...workout, date: '2026-12-27', startAt: '2026-12-27T01:30:00.000Z' } : workout) };
    const next = rebuild({ injuries: [injury('knee')] }, chosen);
    expect(next.workouts[0]).toMatchObject({ state: 'planned', startAt: '2026-12-27T01:30:00.000Z' });
  });
  it('gives planned workouts the new time and new calls, and leaves confirmed ones', () => {
    const agreed = { ...doc, workouts: doc.workouts.map((workout, i) => i === 1 ? { ...workout, state: 'confirmed' as const } : workout) };
    const next = rebuild({ workoutTime: '20:00' }, agreed);
    expect(next.workouts.map((workout) => workout.startAt.slice(11, 16))).toEqual(['14:30', '13:30', '14:30', '14:30', '14:30', '14:30']);
    const calls = next.calls.filter((call) => call.workoutId === next.workouts[2].id);
    expect(calls.map((call) => [call.kind, call.state])).toEqual([
      ['pre_workout', 'scheduled'], ['reminder', 'moved'], ['post_workout', 'moved'], ['reminder', 'scheduled'], ['post_workout', 'scheduled']]);
    expect(calls[1].replacedBy).toBe(calls[3].id);
    expect(next.calls.filter((call) => call.workoutId === next.workouts[1].id)).toEqual(
      doc.calls.filter((call) => call.workoutId === doc.workouts[1].id));
    expect(rebuildPlan(next, ctxAt('2026-12-26T02:36:00.000Z'), before)).toEqual(next);
  });
  it('does not move today\u2019s workout to a time that has gone', () => {
    const next = rebuild({ workoutTime: '07:00' });
    expect(next.workouts[0].startAt).toBe(doc.workouts[0].startAt);
    expect(next.workouts[1].startAt).toBe('2026-12-28T01:30:00.000Z');
  });
  it('does not repeat a call that already happened', () => {
    const now = '2026-12-28T03:00:00.000Z';
    const called = { ...doc, calls: doc.calls.map((call) =>
      call.workoutId === doc.workouts[1].id && call.kind === 'pre_workout' ? { ...call, state: 'completed' as const } : call) };
    const next = rebuild({ callTime: '10:00' }, called, now);
    expect(next.calls.filter((call) => call.workoutId === doc.workouts[1].id && call.kind === 'pre_workout')).toHaveLength(1);
  });
  it('closes every workout when injuries block everything, and leaves past and closed ones', () => {
    const past = { ...doc.workouts[0], id: 'past', date: '2026-12-25', state: 'done' as const };
    const next = rebuild({ injuries: EVERYWHERE }, { ...doc, workouts: [past, ...doc.workouts] });
    expect(next.workouts[0]).toBe(past);
    expect(active(next)).toEqual([]);
    expect(next.workouts[1]).toMatchObject({ state: 'skipped', reason: 'pain' });
    expect(next.calls.every((call) => call.state === 'cancelled')).toBe(true);
  });
  it('follows the calendar of a new time zone', () => {
    const next = rebuild({ timeZone: 'America/New_York' });
    for (const workout of active(next)) expect(localDate(workout.startAt, 'America/New_York')).toBe(workout.date);
  });
});

describe('a day that was closed for a rest day or an injury', () => {
  const start = fillPlan(docOf(), ctxAt());
  const change = (doc: UserDoc, changes: Partial<Profile>, now = NOW) =>
    rebuildPlan({ ...doc, profile: profileOf(changes) }, ctxAt(now), doc.profile);
  const dates = (doc: UserDoc) => active(doc).map((workout) => workout.date).sort();

  it('fills again when the injury is cleared, but not today', () => {
    const hurt = change(start, { injuries: EVERYWHERE });
    expect(active(hurt)).toEqual([]);
    const better = change(hurt, { injuries: EVERYWHERE.map((item) => ({ ...item, cleared: true })) }, '2026-12-26T02:40:00.000Z');
    expect(dates(better)).toEqual(dates(start).slice(1));
    expect(fillPlan(better, ctxAt('2026-12-26T02:45:00.000Z'))).toBe(better);
  });
  it('fills again when the rest day is removed', () => {
    const resting = change(start, { restDays: [1, 7] });
    expect(dates(resting)).not.toContain(MONDAY);
    const back = change(resting, {}, '2026-12-26T02:40:00.000Z');
    expect(dates(back)).toEqual(dates(start));
    expect(back.workouts.filter((workout) => workout.date === MONDAY).map((workout) => workout.state)).toEqual(['skipped', 'planned']);
    expect(fillPlan(back, ctxAt('2026-12-26T02:45:00.000Z'))).toBe(back);
  });
  it('gives no new workout today after pain stopped it', () => {
    const stopped = { ...start, workouts: start.workouts.map((workout, i) =>
      i === 0 ? { ...workout, state: 'skipped' as const, reason: 'pain' as const } : workout) };
    expect(fillPlan(stopped, ctxAt())).toBe(stopped);
  });
  it('does not pile up skipped workouts while everything stays blocked', () => {
    let doc = change(start, { injuries: EVERYWHERE });
    const count = doc.workouts.length;
    for (let day = 1; day <= 10; day++) doc = fillPlan(doc, ctxAt(new Date(Date.parse(NOW) + day * 86_400_000).toISOString()));
    expect(doc.workouts).toHaveLength(count);
  });
});

describe('leftOut', () => {
  it('gives one reason for each move', () => {
    const list = leftOut(profileOf({ equipment: [], injuries: [injury('knee')] }));
    const why = (name: string) => list.find((item) => item.name === name)?.why;
    expect(why('Curl')).toBe('Needs dumbbells');
    expect(why('Squat')).toBe('You told us your knee hurts');
    expect(why('Shoulder press')).toBe('For later: a harder move');
    expect(why('Push-up')).toBeUndefined();
  });
  it('can keep to one type of workout', () => {
    expect(leftOut(profileOf(), 'calisthenics')).toEqual([{ name: 'Reverse lunge', why: 'For later: a harder move' }]);
    expect(leftOut(profileOf(), 'yoga')).toEqual([]);
  });
  it('never mentions weight', () => {
    expect(leftOut(profileOf({ experience: 'regular', ...weighing(95) }))).toEqual([{ name: 'Reverse lunge', why: 'For later: a harder move' }]);
  });
});
