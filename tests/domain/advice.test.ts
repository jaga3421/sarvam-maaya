import { describe, expect, it } from 'vitest';
import { ADVICE_RULES, checkAdvice, checkHeard, painTold, type RawAdvice, readTold } from '@/domain/advice';
import { restWords } from '@/domain/demo';
import { docOf } from './build';

const items = [{ exerciseId: 'plank', sets: 3, holdSeconds: 30, eachSide: false }, { exerciseId: 'glute_bridge', sets: 3, reps: 12, eachSide: false }];
const heard = (sets: string, entries: RawAdvice['entries'], feeling = '', felt: string | null = null, pain_area: string | null = null) =>
  checkHeard({ felt, pain_area, entries, advice: '' }, { sets, feeling }, { items });
const saved = (...told: Parameters<typeof heard>) => heard(...told).entries.map(({ exerciseId, sets }) => [exerciseId, sets.map(({ reps, holdSeconds }) => reps ?? holdSeconds)]);

it('keeps what was said, with holds in seconds and reps as reps', () => {
  const { entries } = heard('Three sets of plank for 30 seconds and three sets of 12 glute bridges', [
    { move: 'plank', said: 'plank', amounts: [30, 30, 30] }, { move: 'glute_bridge', said: 'glute bridges', amounts: [12, 12, 12] }]);
  expect(entries).toEqual([
    { exerciseId: 'plank', sets: [{ holdSeconds: 30 }, { holdSeconds: 30 }, { holdSeconds: 30 }] },
    { exerciseId: 'glute_bridge', sets: [{ reps: 12 }, { reps: 12 }, { reps: 12 }] }]);
});

it.each([
  ['a one minute plank', [{ move: 'plank', said: 'plank', amounts: [60] }], [['plank', [60]]]],
  ['planks thirty, thirty and twenty five', [{ move: 'plank', said: 'planks', amounts: [30, 30, 25] }], [['plank', [30, 30, 25]]]],
  // A number, a count or a move that nobody said.
  ['three sets of planks', [{ move: 'plank', said: 'planks', amounts: [30, 30, 30] }], []],
  ['planks for 30 seconds', [{ move: 'plank', said: 'planks', amounts: [30, 30, 30] }], []],
  ['planks 30, 30', [{ move: 'plank', said: 'planks', amounts: [30, 30, 30] }], []],
  ['three rounds of planks, half a minute each', [{ move: 'plank', said: 'planks', amounts: [30] }], []],
  ['planks 30', [{ move: 'squat', said: 'squats', amounts: [30] }], []],
  ['three sets of 15 crunches', [{ move: 'unknown', said: 'crunches', amounts: [15, 15, 15] }], []],
  ['planks 0', [{ move: 'plank', said: 'planks', amounts: [0] }], []],
  ['just some planks', [{ move: 'plank', said: 'planks', amounts: [] }], []],
] as [string, RawAdvice['entries'], unknown][])('%s', (text, entries, want) => expect(saved(text, entries)).toEqual(want));

it.each([
  ['It was hard', 'hard', 'hard'], ['easy, I feel great', 'easy', 'easy'], ['tired but good', 'right', null], ['a long day at work', 'hard', null],
  ['it was not that hard', 'hard', null], ['hard at first and then easy', 'easy', null], ['it was hard', 'easy', null],
])('how it felt, from "%s" and "%s": %s', (feeling, felt, want) => expect(heard('', [], feeling, felt).felt).toBe(want));

it('hears pain in the words and from the model', () => {
  expect(painTold({ sets: 'three planks', feeling: 'my knee hurts' })).toBe('ask');
  expect(painTold({ sets: '', feeling: 'I have chest pain' })).toBe('urgent');
  expect(painTold({ sets: 'three planks', feeling: 'Tired, but good' })).toBe('none');
  expect(heard('', [], 'my shoulder is bad', null, 'shoulder').hasPain).toBe(true);
});

it('takes only text, on one line and not too long', () => {
  expect(readTold({ sets_and_reps: ' 3 \n sets\u0000 ', feeling: { a: 1 } })).toEqual({ sets: '3 sets', feeling: '' });
  expect(readTold({ sets_and_reps: 'a'.repeat(1_000) }).sets).toHaveLength(400);
});

describe('the sentence about rest', () => {
  const inRules = [...ADVICE_RULES.matchAll(/"advice":"([^"]+)"/g)].map((match) => match[1]!);
  it.each([...inRules, ...['2026-12-26T03:30:00.000Z', '2026-12-26T14:30:00.000Z'].map((now) => restWords(docOf(), { now })), "It was hard, so have a quiet evening and get a good night's sleep."])('says: %s', (text) => expect(checkAdvice(text)).toBe(text));
  it.each([
    'Sleep for 8 hours tonight.', 'Sleep for eight hours tonight.', 'Rest, and put ice on it.', 'Drink a protein shake and rest.', 'Rest your back tonight.',
    'Rest now, and tomorrow do some squats.', 'Well done, that was great today.', 'Rest well, this will heal you.', 'Are you going to sleep early?', 'Take a pill and sleep well.',
    'Rest well {{user_name}}.', 'Ruh dich aus und schlaf gut über Nacht.', 'Rest.', `Rest ${'and rest '.repeat(20)}well.`, 'A light walk and an easy evening.',
  ])('does not say: %s', (text) => expect(checkAdvice(text)).toBeNull());
});
