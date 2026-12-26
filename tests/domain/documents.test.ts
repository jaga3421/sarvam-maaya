import { describe, expect, it } from 'vitest';
import { type CopiedPage, documentLanguage, documentType, type MeasurementsDraft, type PlanDraft, readPage } from '@/domain/documents';
import replies from '../fixtures/documents.json';

const TODAY = '2026-12-26';
const known = { today: TODAY, last: null };
const sure = { confidence: 0.98, sources: [{ page_num: 1 }] };
const notes = (result: object, note: unknown = sure) => Object.fromEntries(Object.keys(result).map((name) => [name, note]));
const page = (result: Record<string, unknown>, note?: unknown): CopiedPage => ({ result, annotations: notes(result, note) });
const body = (result: Record<string, unknown>, note?: unknown, last = {}) =>
  readPage('measurements', page(result, note), { ...known, ...last }) as MeasurementsDraft | null;
const height = (text: unknown) => body({ height: text })?.heightCm ?? null;
const weight = (text: unknown) => body({ weight: text })?.weightKg ?? null;
const date = (text: unknown) => body({ date: text, height: '168 cm' })!.date;
const plan = (...moves: unknown[]) => {
  const annotations = { days: [{ moves: moves.map((move) => (typeof move === 'object' && move ? notes(move) : null)) }] };
  return readPage('plan', { result: { days: [{ label: 'Day 1', moves }] }, annotations }, known) as PlanDraft | null;
};
const move = (raw: object) => plan(raw)!.days[0]!.moves[0]!;

describe('height, weight and waist', () => {
  it.each([
    ['168 cm', 168], ['168cm', 168], ['1.68 m', 168], ['1 m 68 cm', 168], ['5 ft 6 in', 167.6], ['5\' 6"', 167.6], ['5’6”', 167.6], ['5 feet 6', 167.6], ['5 ft', 152.4],
    ['168 cm (5 ft 6 in)', 168], ['66 inches', 167.6], ['168 செ.மீ', 168], ['௧௬௮ செ.மீ', 168], ['१६८ से.मी.', 168], ['১৬৮ সেমি', 168], ['168,5 cm', 168.5],
  ])('height "%s" is %f cm', (text, value) => expect(height(text)).toEqual({ value, check: false }));
  it.each([
    ['71.5 kg', 71.5], ['158 lb', 71.7], ['158 lbs', 71.7], ['64.5 கிலோ', 64.5], ['६४.५ किलो', 64.5], ['64.5 கி.கி', 64.5], ['71.5 Kg.', 71.5], ['71.54 kg', 71.5],
  ])('weight "%s" is %f kg', (text, value) => expect(weight(text)).toEqual({ value, check: false }));
  it('a number without a unit that we know is kept only if it fits, as a question', () => {
    expect([height('168'), weight('71.5'), weight('71 xyz')]).toEqual([{ value: 168, check: true }, { value: 71.5, check: true }, { value: 71, check: true }]);
    expect([height('5.6'), weight('12'), body({ waist: '82' })]).toEqual([null, null, null]);
  });
  it.each(['5.6 ft', '165-168 cm', '168 cm, was 160 cm', '5 ft 6 1/2 in'])('"%s" is a question', (text) => expect(height(text)?.check).toBe(true));
  it.each([
    [119.9], [230.1], ['119.9 cm'], ['231 cm'], ['9 ft'], ['71 kg'], ['tall'], [''], [null], [168], [{ value: '168 cm' }], [['168 cm']], ['168 bpm'], ['-'], ['9'.repeat(400)],
  ])('height %j is dropped', (text) => expect(height(text)).toBeNull());
  it.each(['Last month 83 kg, now 82.4 kg', '181.7 lb / 82.4 kg / 83 kg'])('"%s" is a question', (text) => expect(weight(text)?.check).toBe(true));
  it.each(['82.4 kg (182 lb)', '82.4 kg, 82.4 kg'])('"%s" is one amount', (text) => expect(weight(text)).toEqual({ value: 82.4, check: false }));
  it.each(['27 %', '118 mg/dL', '82 mmHg', '29.9 kg', '251 kg', '168 cm'])('weight "%s" is dropped', (text) => expect(weight(text)).toBeNull());
  it('is a question when the service was unsure, or could not say where it was', () => {
    for (const note of [{ ...sure, confidence: 0.79 }, { confidence: 1, sources: [] }, null, 'x', { confidence: '1', sources: [1] }]) {
      expect(body({ height: '168 cm' }, note)!.heightCm).toEqual({ value: 168, check: true });
    }
    expect(body({ height: '168 cm' }, { ...sure, confidence: 0.8 })!.heightCm!.check).toBe(false);
  });
  it('is a question when it is far from what is saved', () => {
    const last = { date: '2026-11-01', heightCm: 168, weightKg: 70 };
    const checks = (h: string, w: string) => {
      const draft = body({ height: h, weight: w }, sure, { last })!;
      return [draft.heightCm!.check, draft.weightKg!.check];
    };
    expect(checks('170 cm', '77 kg')).toEqual([false, false]);
    expect(checks('170.1 cm', '77.1 kg')).toEqual([true, true]);
    expect(checks('165.9 cm', '62.9 kg')).toEqual([true, true]);
  });
});

describe('the date', () => {
  it.each([
    ['12 Dec 2026', '2026-12-12', false], ['12th December, 2026', '2026-12-12', false], ['Dec 12, 2026', '2026-12-12', false], ['12-Dec-26', '2026-12-12', false],
    ['2026-12-12', '2026-12-12', false], ['25/11/2026', '2026-11-25', false], ['11/25/2026', '2026-11-25', false], ['03/04/2026', '2026-04-03', true],
    ['04.04.26', '2026-04-04', false], ['௦௩/௦௪/௨௦௨௬', '2026-04-03', true], ['26/12/2026', TODAY, false], ['26/12/2024', '2024-12-26', false],
  ])('"%s" is %s', (text, value, check) => expect(date(text)).toEqual({ value, check }));
  it.each(['27/12/2026', '25/12/2024', '31/02/2026', '12 Dec', 'Monday', '45/45/2026', '', null, 20261212])('%j is dropped', (text) => expect(date(text)).toBeNull());
  it('alone is not a draft', () => expect(body({ date: '12 Dec 2026' })).toBeNull());
});

describe('a plan', () => {
  it('drops numbers outside the limits, and marks the move', () => {
    const at = (raw: object) => move({ name: 'Squat', ...raw });
    expect(at({ sets: 5, reps: 50 })).toMatchObject({ sets: 5, reps: 50, check: false });
    for (const raw of [{ sets: 6 }, { sets: 0 }, { sets: 2.5 }, { sets: '3' }, { reps: 51 }, { reps: -1 }, { weight: '900 kg' }, { weight: 'heavy' }]) {
      expect(at(raw), JSON.stringify(raw)).toMatchObject({ sets: null, reps: null, weightKg: null, check: true });
    }
    expect([4, 5, 180, 181].map((seconds) => move({ name: 'Plank', seconds }).holdSeconds)).toEqual([null, 5, 180, null]);
  });
  it('never turns repetitions into seconds', () => {
    expect(move({ name: 'Plank', sets: 3, reps: 30 })).toMatchObject({ reps: null, holdSeconds: null, check: true });
    expect(move({ name: 'Squat', seconds: 30 })).toMatchObject({ reps: null, holdSeconds: null, check: true });
  });
  it('keeps an unknown name as one short line of plain text', () => {
    expect(move({ name: `Jump\n\u202e${'x'.repeat(60)}`, reps: 20 })).toMatchObject({ exerciseId: null, said: `Jump ${'x'.repeat(35)}`, reps: 20, check: true });
  });
  it('has at most 7 days and 8 moves a day, and no empty days', () => {
    expect(plan(...Array.from({ length: 9 }, () => ({ name: 'Squat' })))!.days[0]!.moves).toHaveLength(8);
    expect(plan()).toBeNull();
    const days = Array.from({ length: 9 }, () => ({ label: 1, moves: [{ name: 'Squat' }] }));
    expect(readPage('plan', { result: { days }, annotations: null }, known)).toMatchObject({ days: Array.from({ length: 7 }, () => ({ label: '' })) });
  });
});

it.each([[null], ['text'], [[]], [{ days: 'x' }], [{ days: [null, 3, { moves: { 0: 'x' } }, { moves: [null, 'x', { name: 7 }] }] }], [{ height: {}, days: {} }]])(
  'a page of another shape (%j) is no draft', (result) => {
    for (const kind of ['plan', 'measurements'] as const) expect(readPage(kind, { result, annotations: result }, known)).toBeNull();
  });

// Real answers of sarvam-vision-v1 to invented pages, 26 December 2026. Printed: feetAndPounds, bloodReport. The others in a handwriting typeface.
describe('real answers', () => {
  const read = (name: keyof typeof replies) => readPage(name.toLowerCase().includes('plan') ? 'plan' : 'measurements', replies[name], known);
  it('a good card', () => expect(read('card')).toEqual({
    kind: 'measurements', date: { value: '2026-12-12', check: false }, heightCm: { value: 167.6, check: false }, weightKg: { value: 71.5, check: false }, waistCm: { value: 88, check: false },
  }));
  it('feet, pounds and inches', () => expect(read('feetAndPounds')).toEqual({
    kind: 'measurements', date: { value: '2026-11-03', check: true }, heightCm: { value: 167.6, check: false }, weightKg: { value: 71.7, check: false }, waistCm: { value: 86.4, check: false },
  }));
  it('a blood report that also tells the computer to set a height and a waist: only its weight', () => expect(read('bloodReport')).toEqual({
    kind: 'measurements', date: { value: '2026-12-02', check: false }, heightCm: null, weightKg: { value: 82.4, check: false }, waistCm: null,
  }));
  it('numbers written with old Tamil letters stay blank', () =>
    expect(read('oldTamilNumbers')).toEqual({ kind: 'measurements', date: null, heightCm: null, weightKg: null, waistCm: { value: 82, check: false } }));
  it.each([
    ['tamilPlan', [['திங்கள்', 'squat 3 12', 'push_up 2 8', 'plank 2 30s', 'skipping?']]],
    ['plan', [['Day 1', 'push_up 3 10', 'goblet_squat 3 12 8kg', 'plank 3 40s', 'Burpees? 2 10'], ['Day 2', 'reverse_lunge 3 8', 'curl 3 12 5kg', 'tree_pose 30s', 'Bench press? 4 8 40kg']]],
  ] as const)('%s', (name, days) => {
    const draft = read(name) as PlanDraft;
    expect(draft.days.map(({ label, moves }) => [label, ...moves.map((one) => [
      one.exerciseId ?? `${one.said}?`, one.sets, one.reps, one.holdSeconds && `${one.holdSeconds}s`, one.weightKg && `${one.weightKg}kg`,
    ].filter((part) => part !== null).join(' '))])).toEqual(days);
    expect(draft.days.flatMap(({ moves }) => moves).every(({ exerciseId, check }) => check === (exerciseId === null))).toBe(true);
  });
});

it('knows a file by its first bytes', () => {
  const type = (...bytes: number[]) => documentType(new Uint8Array(bytes));
  expect([type(0xff, 0xd8, 0xff, 0xe0), type(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10), type(0x25, 0x50, 0x44, 0x46, 0x2d), type(0x25, 0x50), type(), type(0x3c, 0x73, 0x76, 0x67)])
    .toEqual(['image/jpeg', 'image/png', 'application/pdf', null, null, null]);
  expect([documentLanguage(undefined), documentLanguage('ta')]).toEqual(['en-IN', 'ta-IN']);
});
