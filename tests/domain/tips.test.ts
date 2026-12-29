import { describe, expect, it } from 'vitest';
import { buildFacts } from '@/domain/facts';
import { areTipsReady, checkTips, ideasIn, keepTips, problemWithFood, problemWithStretch, readyTips, sparesInjuries, tipFacts, tipInput, tipRules } from '@/domain/tips';
import { addMinutes } from '@/domain/time';
import type { BodyArea, Call, CallKind, CoachTips, FoodPreference, Stretch, UserDoc, Workout } from '@/domain/types';
import { ctxAt, docOf, injury, NOW, profileOf, workoutOn } from './build';

const EVENING = '2026-12-26T14:30:00.000Z';
const callOf = (kind: CallKind, changes: Partial<Call> = {}): Call =>
  ({ id: 'call', workoutId: 'today', kind, dueAt: NOW, state: 'ringing', attempt: 1, origin: 'plan', events: [], ...changes });
const yesterday = workoutOn('yesterday', '2026-12-25', { state: 'done', log: {
  entries: [{ exerciseId: 'push_up', variant: 'knee', sets: [{ reps: 10 }, { reps: 8 }] }], felt: 'hard', source: 'typed', confirmedAt: NOW, note: 'secret note' } });
const docWith = (today: Partial<Workout> = {}, changes: Partial<UserDoc> = {}) =>
  docOf(profileOf({ displayName: 'Secret Name' }), { workouts: [yesterday, workoutOn('today', '2026-12-26', today)], ...changes });
const factsOf = (doc: UserDoc, kind: CallKind = 'pre_workout', now = NOW) => tipFacts(doc, ctxAt(now), callOf(kind))?.facts;

const food = (say: string, name = say) => ({ name: name.replace(/[^a-z ]/gi, '').slice(0, 60), say });
const stretch = (say: string, loads: BodyArea[] = [], name = 'Move'): Stretch => ({ name, say, loads });
const FOOD = [food('Have a ripe guava with a little salt.', 'Guava'), food('Try some roasted makhana from the kitchen.', 'Makhana'), food('Soaked raisins are soft and sweet.', 'Raisins')];
const STRETCHES = [
  stretch('Roll your wrists slowly in both directions.', ['wrist'], 'Wrist rolls'), stretch('Swing your arms gently across your chest.', ['shoulder'], 'Arm swings'),
  stretch('March softly on the spot and lift your feet.', ['hip', 'knee', 'ankle'], 'Soft march'),
];

describe('what the ideas are made from', () => {
  it('is the workout, the clock, the food preference and the last workout', () => {
    expect(factsOf(docWith())).toEqual({
      when: 'before', type: 'calisthenics', now: '8:05 AM', startsAt: '7:00 PM', minutes: 655, food: 'veg',
      moves: [{ name: 'knee push-ups', amounts: '2 sets of 10' }, { name: 'plank', amounts: '2 holds of 15 seconds' }],
      uses: ['shoulder', 'elbow', 'wrist', 'back'],
      last: { day: 'Yesterday', status: 'done', moves: ['knee push-ups'], felt: 'hard' }, recent: { food: [], stretches: [] }, kitchen: expect.any(String),
    });
  });
  it('is what was logged after a workout, or the moves alone without a log', () => {
    expect(factsOf(docWith(yesterday.log && { state: 'done', log: yesterday.log }), 'post_workout', EVENING)).toMatchObject({
      when: 'after', moves: [{ name: 'knee push-ups', amounts: '2 sets: 10 and 8 reps' }], felt: 'hard' });
    expect(factsOf(docWith({ state: 'done' }), 'post_workout', EVENING)!.moves).toEqual([{ name: 'knee push-ups', amounts: '' }, { name: 'plank', amounts: '' }]);
  });
  it('never holds a name, a note, a weight or an injury', () => {
    const doc = docWith({}, {});
    const hurt = { ...doc, profile: { ...doc.profile!, injuries: [injury('knee')] } };
    const sent = `${tipInput(factsOf(hurt)!)}${tipRules(factsOf(hurt)!)}`;
    expect(sent).toContain('knee push-ups');
    expect(tipInput(factsOf(hurt)!)).toBe(tipInput(factsOf(doc)!));
    expect(sent).not.toMatch(/secret|\b64\b|162/i);
  });
  it.each<[string, Partial<Workout>]>([['not logged', {}], ['skipped', { state: 'skipped', reason: 'user_skipped' }], ['ended by pain', { state: 'done', reason: 'pain' }]])(
    'is nothing after a workout that was %s', (_, today) => expect(factsOf(docWith(today), 'post_workout', EVENING)).toBeUndefined());
  it('tells how much time is left to eat', () => {
    const at = (minutes: number) => (JSON.parse(tipInput({ ...factsOf(docWith())!, minutes })) as { time_to_eat: string }).time_to_eat;
    expect([at(30), at(90), at(180)].map((text) => text.slice(0, 32))).toEqual([
      'The workout is very soon. Only s', 'There is time for a light snack,', 'There is time for a simple, ligh']);
  });
  it('says "just right", because "right" alone has other meanings', () => {
    const facts = factsOf(docWith())!;
    const told = (felt: 'right' | 'hard') => JSON.parse(tipInput({ ...facts, felt, last: { ...facts.last!, felt } })) as { it_felt: string; last_time: { felt: string } };
    expect(told('right')).toMatchObject({ it_felt: 'just right', last_time: { day: 'Yesterday', felt: 'just right' } });
    expect(told('hard')).toMatchObject({ it_felt: 'hard', last_time: { felt: 'hard' } });
  });
  it('remembers the last three answered calls of the same kind', () => {
    const tips = (name: string): CoachTips => ({ madeFrom: 'x', at: NOW, food: [food('x', name)], stretches: [stretch('x', [], `${name} move`)] });
    const old = (name: string, day: number, changes: Partial<Call> = {}) =>
      callOf('pre_workout', { id: name, state: 'completed', answeredAt: `2026-12-${day}T03:00:00.000Z`, coachLine: { madeFrom: '', own: '', english: '', tips: tips(name) }, ...changes });
    const calls = [old('a', 20), old('b', 21), old('c', 22), old('d', 23), old('missed', 24, { answeredAt: undefined }), old('after', 24, { kind: 'post_workout' })];
    expect(factsOf(docWith({}, { calls }))!.recent).toEqual({ food: ['d', 'c', 'b'], stretches: ['d move', 'c move', 'b move'] });
  });
});

describe('a food idea', () => {
  const check = (say: string, preference: FoodPreference = 'non_veg', minutes = 90) => problemWithFood(food(say), { food: preference, when: 'before', now: '5:30 PM', minutes });
  it('names the food in the sentence, because the coach sees no more', () => {
    expect(problemWithFood({ name: 'pomegranate', say: 'Have a few sweet red seeds from the fruit.' }, { food: 'veg', when: 'before', now: '5:30 PM', minutes: 90 })).toBe('unnamed');
  });
  it.each<[string, FoodPreference[]]>([
    ['Boiled eggs with a little pepper are simple.', ['egg', 'non_veg']], ['Grilled fish with lemon is a light choice.', ['non_veg']],
    ['Fresh curd with a few berries is cooling.', ['veg', 'none', 'egg', 'non_veg']], ['Peanut butter on toast is quick to make.', ['veg', 'none', 'egg', 'non_veg', 'vegan']],
    ['Coconut milk with mango is a soft treat.', ['veg', 'none', 'egg', 'non_veg', 'vegan']], ['Paneer bhurji with toast is easy to make.', ['veg', 'none', 'egg', 'non_veg']],
    ['Baingan is eggplant roasted over a flame.', ['veg', 'none', 'egg', 'non_veg', 'vegan']], ['A date with honey is sweet and quick.', ['veg', 'none', 'egg', 'non_veg']],
  ])('%s', (say, allowed) => {
    const all: FoodPreference[] = ['veg', 'none', 'egg', 'non_veg', 'vegan'];
    expect(all.filter((one) => check(say, one) === null)).toEqual(all.filter((one) => allowed.includes(one)));
  });
  it.each<[string, string]>([
    ['Eat two bananas before you start.', 'amount'], ['Eat 2 bananas before you start.', 'signs'], ['A bowl of sprouts is fresh and light.', 'amount'],
    ['Sprouts give you protein for the workout.', 'health'], ['A banana gives you quick energy.', 'health'], ['Ginger relieves a sore stomach.', 'health'],
    ['Stir some whey powder into water.', 'health'], ['Black coffee wakes you up nicely.', 'never'], ['A beef sandwich is filling and warm.', 'never'],
    ['Try a guava. It is fresh.', 'signs'], ['Do you like a ripe guava?', 'signs'], ['{{call_token}} is a nice fruit.', 'signs'], ['Guava.', 'length'], ['Fresh coconut water keeps you hydrated.', 'claim'],
  ])('%s is refused: %s', (say, problem) => expect(check(say)).toBe(problem));
  it('is for the meal of this hour', () => {
    const dinner = (now: string, minutes = 0) => problemWithFood(food('Have warm khichdi with ghee for dinner.'), { food: 'veg', when: minutes ? 'before' : 'after', now, minutes });
    expect([dinner('1:15 PM'), dinner('8:00 AM'), dinner('12:10 AM'), dinner('8:30 PM'), dinner('2:00 PM', 300)]).toEqual(['hour', 'hour', 'hour', null, null]);
  });
  it('is no meal when the workout is very soon', () => {
    expect(check('Lemon rice from lunch is simple and soft.', 'veg', 30)).toBe('heavy');
    expect(check('Lemon rice from lunch is simple and soft.', 'veg', 180)).toBeNull();
  });
});

describe('a stretch', () => {
  it.each<[string, string | null]>([
    ['Roll one shoulder at a time, slow and easy.', null], ['Do a few slow squats to wake up your legs.', 'exercise'], ['Hold the stretch for thirty seconds.', 'amount'],
    ['This prevents pain in your lower back.', 'health'], ['Swing your arms to loosen your shoulders.', null],
    ['Reach your arms up high to stretch your neck.', 'parts'], ['Tilt your head gently to stretch your neck.', null], ['Swing your arms softly to loosen your calves.', 'parts'],
    ['Step one foot back to stretch your calves.', null], ['March on the spot to open your chest.', 'parts'], ['Fold forward slowly to stretch your hamstrings.', null],
    ['Clasp your hands behind you to open your chest.', null], ['Roll your ankles slowly in both directions.', null],
  ])('%s: %s', (say, problem) => expect(problemWithStretch(stretch(say))).toBe(problem));

  const spares = (tip: Stretch, ...areas: BodyArea[]) => sparesInjuries(tip, areas.map((area) => injury(area)));
  it('is left out when its words or its writer name an injured part', () => {
    expect(spares(STRETCHES[2]!, 'knee')).toBe(false);
    expect(spares({ ...STRETCHES[2]!, loads: [] }, 'knee')).toBe(false);
    expect(spares(stretch('Kneel down and breathe slowly.'), 'knee')).toBe(false);
    expect(spares(STRETCHES[0]!, 'knee')).toBe(true);
    expect(spares({ ...STRETCHES[0]!, loads: ['knee'] }, 'knee')).toBe(false);
  });
  it('that nobody can place is left out for anybody with an injury, but not sleep', () => {
    const vague = stretch('Move slowly like a wave in the sea.');
    expect(spares(vague, 'wrist')).toBe(false);
    expect(spares(vague)).toBe(true);
    expect(spares(stretch('Go to sleep at your usual time tonight.'), 'wrist', 'other')).toBe(true);
    expect(spares(STRETCHES[0]!, 'other')).toBe(false);
    expect(sparesInjuries(STRETCHES[2]!, [injury('knee', true)])).toBe(true);
  });
});

describe('a reply', () => {
  const [one, two, three] = FOOD;
  const [first, second] = STRETCHES;
  it.each<[string, unknown]>([
    ['by name', { food_1: one, food_2: two, stretch_1: first, stretch_2: second }], ['in lists', { food: [one, two], stretches: [first, second] }],
    ['in a list of parts', [{ food_1: one }, { food_2: two }, { stretch_1: first }, { stretch_2: second }]],
    ['with broken ideas between', { food_1: one, food_2: { name: 'No words' }, food_3: two, stretch_1: first, stretch_2: 'text', stretch_3: second, more: three }],
  ])('is read %s', (_, reply) => expect(ideasIn(reply)).toEqual({ food: [one, two], stretches: [first, second] }));
  it('is read without the parts that a stretch loads, and with parts that we do not know', () => {
    expect(ideasIn({ stretch_1: { name: 'A', say: 'B' }, stretch_2: { name: 'C', say: 'D', loads: ['chest', 'neck'] } }).stretches.map(({ loads }) => loads)).toEqual([[], ['neck']]);
    expect([ideasIn(null), ideasIn('x'), ideasIn([one])]).toEqual(Array(3).fill({ food: [], stretches: [] }));
  });

  const facts = factsOf(docWith())!;
  it('holds as it is, and loses only the topic in which an idea is wrong', () => {
    expect(checkTips({ food: FOOD, stretches: STRETCHES }, facts)).toEqual({ food: FOOD, stretches: STRETCHES });
    const egg = food('Boiled eggs with a little pepper are simple.', 'Eggs');
    expect(checkTips({ food: [...FOOD.slice(1), egg], stretches: STRETCHES }, facts)).toEqual({ food: [], stretches: STRETCHES });
  });
  it('loses an idea with a wrong form alone, and a helping out of the sentence', () => {
    const { food: held } = checkTips({ food: [FOOD[0]!, food('Eat two soft idlis with chutney.', 'Idli'), food('Have a small handful of roasted chana now.', 'Chana')], stretches: [] }, facts);
    expect(held.map(({ say }) => say)).toEqual([FOOD[0]!.say, 'Have roasted chana.']);
  });
  it('puts the stretches for what the moves use first', () => {
    const [wrist, , march] = STRETCHES;
    expect(checkTips({ food: [], stretches: [march!, wrist!] }, facts).stretches).toEqual([wrist, march]);
  });
  it('needs two different ideas, and not too many', () => {
    expect(checkTips({ food: [FOOD[0]!, FOOD[0]!], stretches: [STRETCHES[0]!] }, facts)).toEqual({ food: [], stretches: [] });
    expect(checkTips({ food: [...FOOD, ...FOOD], stretches: [] }, facts).food).toEqual([]);
  });
  it('gives what was not told lately, and falls back to it only when too little is new', () => {
    const told = (...names: string[]) => checkTips({ food: FOOD, stretches: [] }, { ...facts, recent: { food: names, stretches: [] } }).food.map(({ name }) => name);
    expect(told('ripe guava')).toEqual(['Makhana', 'Raisins']);
    expect(told('Guava', 'Makhana')).toEqual(['Raisins', 'Guava', 'Makhana']);
  });
});

describe('the ideas of a call', () => {
  const withTips = (doc: UserDoc, call = callOf('pre_workout')) => {
    const ringing = { ...doc, calls: [call] };
    return keepTips(ringing, ctxAt(), 'call', { madeFrom: tipFacts(ringing, ctxAt(), call)!.key, at: NOW, food: FOOD, stretches: STRETCHES });
  };
  it('reach the coach, one sentence each, after how the person eats', () => {
    const { doc, result } = withTips(docWith());
    expect(result).toBe(true);
    const facts = buildFacts(doc, ctxAt(), doc.calls[0]!, '', readyTips(doc, ctxAt(), doc.calls[0]!));
    expect(facts).toMatchObject({
      meal_tip: `Eats vegetarian. ${FOOD.map(({ say }) => say).join(' ')}`, stretch_tip: STRETCHES.map(({ say }) => say).join(' ') });
  });
  it('leave out what loads an injury that is reported after they were written', () => {
    const { doc } = withTips(docWith());
    const hurt = { ...doc, profile: { ...doc.profile!, injuries: [injury('knee')] } };
    expect(readyTips(hurt, ctxAt(), hurt.calls[0]!).stretches).toEqual([STRETCHES[0]!.say, STRETCHES[1]!.say]);
  });
  it('are not told when they are old or about another workout, and nothing fixed stands in for them', () => {
    const { doc } = withTips(docWith());
    const none = { eats: 'Eats vegetarian.', food: [], stretches: [] };
    expect(readyTips(doc, ctxAt(addMinutes(NOW, 31)), doc.calls[0]!)).toEqual(none);
    const moved = { ...doc, workouts: doc.workouts.map((one) => (one.id === 'today' ? { ...one, startAt: EVENING } : one)) };
    expect(areTipsReady(moved, ctxAt(), moved.calls[0]!)).toBe(false);
    const open = docWith();
    const unset = { ...open, profile: { ...open.profile!, food: 'none' as const } };
    expect(buildFacts(unset, ctxAt(), callOf('pre_workout'), '', readyTips(unset, ctxAt(), callOf('pre_workout')))).toMatchObject({ meal_tip: 'none', stretch_tip: 'none' });
  });
  it('come too late for a call that was answered, and keep the line about the last workout', () => {
    expect(withTips(docWith(), callOf('pre_workout', { state: 'in_call' })).result).toBe(false);
    const line = { madeFrom: 'm', own: 'o', english: 'e' };
    expect(withTips(docWith(), callOf('pre_workout', { coachLine: line })).doc.calls[0]!.coachLine).toMatchObject(line);
  });
});
