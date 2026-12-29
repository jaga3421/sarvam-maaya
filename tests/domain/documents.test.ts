import { describe, expect, it } from 'vitest';
import { type CopiedPage, documentLanguage, documentType, draftNotes, type MeasurementsDraft, type PlanDraft, readPage } from '@/domain/documents';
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
  const rows = moves.map((move) => (typeof move === 'object' && move ? { day: 'Day 1', ...move } : move));
  const annotations = { rows: rows.map((row) => (typeof row === 'object' && row ? notes(row) : null)) };
  return readPage('plan', { result: { rows }, annotations }, known) as PlanDraft | null;
};
/** A page with these headings and lines, of which the table has only these days, each with one move. */
const compare = (headings: string | null, days: unknown[], lines: string | null = null) => {
  const { emptyDays, hasMore, isCut } = readPage('plan', { result: { headings, lines, rows: days.map((day) => ({ day, name: 'Squat' })) }, annotations: null }, known) as PlanDraft;
  return { emptyDays, hasMore, isCut };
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
    const rows = Array.from({ length: 9 }, (_, i) => ({ day: `Day ${i + 1}`, name: 'Squat' }));
    const draft = readPage('plan', { result: { rows }, annotations: null }, known) as PlanDraft;
    expect(draft.days.map(({ label }) => label)).toEqual(rows.slice(0, 7).map(({ day }) => day));
    expect([draft.isCut, plan(...rows)!.isCut, plan(...rows.slice(0, 8).map(() => ({ name: 'Squat' })))!.isCut]).toEqual([true, true, false]);
  });
  it('starts a day with each new heading, and marks a move without one', () => {
    const rows = [['1', 'Squat'], ['Day 1', 'Plank'], [null, 'Lunges'], ['2', 'Squat'], ['Day 1', 'Squat']].map(([day, name]) => ({ day, name }));
    const { days } = readPage('plan', { result: { rows }, annotations: { rows: rows.map((row) => notes(row)) } }, known) as PlanDraft;
    expect(days.map(({ label, moves }) => [label, ...moves.map(({ check }) => check)])).toEqual([['Day 1', false, false, true], ['Day 2', false], ['Day 1', false]]);
    expect(compare(null, [null, null])).toEqual({ emptyDays: [], hasMore: false, isCut: false });
  });
});

describe('a loss is never silent', () => {
  it.each([
    ['Monday|Wednesday', ['Monday'], ['Wednesday']], ['Day 1|Day 2|Day 3', ['1'], ['Day 2', 'Day 3']], ['MON - push | WED - rest | THU', ['Mon', 'Thurs'], []],
    ['திங்கள்|செவ்வாய்|வெள்ளி', ['திங்கள்'], ['Tuesday', 'Friday']], ['सोमवार|बुधवार', ['सोमवार'], ['Wednesday']], ['நாள் ௧|நாள் ௨', ['நாள் ௧'], ['Day 2']],
    ['Monday|Thursday|Monday|Thursday', ['Monday', 'Thursday', 'Monday'], ['Thursday']], ['Push day|Leg day', ['Push day'], ['']],
    [null, ['Day 1', 'Day 3'], ['Day 2']], [null, ['Monday', 'Friday'], []], ['', ['Sunday'], []],
    // Without a separator, with commas, and with two days in one heading.
    ['Monday Wednesday Friday', ['Monday', 'Friday'], ['Wednesday']], ['Monday, chest, Wednesday, legs, Sunday rest', ['Monday, chest'], ['Wednesday']],
    ['Day 1, Day 2, Day 3', ['Day 1', 'Day 3'], ['Day 2']], ['நாள் 1, நாள் 2', ['நாள் 1'], ['Day 2']], ['திங்கள், புதன்', ['திங்கள்'], ['Wednesday']],
    ['Monday, Thursday, Monday, Thursday', ['Monday', 'Thursday', 'Monday'], ['Thursday']], ['Mon / Thu push|Tue legs', ['Mon / Thu push', 'Tue legs'], []],
    ['திங்கள் Monday|Day 2 Tuesday', ['Monday', 'Tuesday'], []], ['Monday sun salutation', ['Monday'], []],
  ])('the headings %j and the days %j: %j is missing', (headings, days, missing) => expect(compare(headings, days).emptyDays).toEqual(missing));
  it('counts a day whose heading was read in two ways as there only when no line is missing', () => {
    expect(compare('Monday|Friday', ['Monday', 'Fridge'], 'Squat 1|Squat 2').emptyDays).toEqual([]);
    expect(compare('Monday|Friday', ['Monday', 'Fridge'], 'Squat 1|Squat 2|Squat 3').emptyDays).toEqual(['Friday']);
    expect(compare('Monday|Friday', ['Monday', 'Fridge']).emptyDays).toEqual(['Friday']);
  });
  it('takes "Rest" on its own line as the day above it only when no line is missing', () => {
    expect(compare('Monday|Sunday|Rest', ['Monday'], 'Squat 1').emptyDays).toEqual([]);
    expect(compare('Monday|Sunday|Rest', ['Monday'], 'Squat 1|Squat 2').emptyDays).toEqual(['Sunday']);
    expect(compare('Monday|Friday|Sunday - Rest', ['Monday'], 'Squat 1').emptyDays).toEqual(['Friday']);
  });
  it('compares the number of lines, also when we drop one ourselves', () => {
    expect([compare(null, ['Monday'], 'Squat 3 x 8\nPlank').hasMore, compare(null, ['Monday', 'Monday'], 'Squat | Plank | 12').hasMore]).toEqual([true, false]);
    const rows = [{ name: 'Squat' }, { name: ' ' }];
    expect(readPage('plan', { result: { lines: 'Squat|Plank', rows }, annotations: null }, known)).toMatchObject({ hasMore: true });
  });
  it('says it in words', () => {
    const say = (headings: string | null, days: string[], lines?: string) =>
      draftNotes({ kind: 'plan', days: [], ...compare(headings, days, lines) });
    expect(say('Monday|Wednesday', ['Monday'], 'a|b')).toEqual(['We found no exercises for Wednesday. Please check the page.']);
    expect(say('Day 1|Day 2|Legs', ['Day 1'])).toEqual(['We found no exercises for Day 2 and another day. Please check the page.']);
    expect(say(null, ['Monday'], 'a|b')).toEqual(['We may have missed some exercises. Please check the page.']);
    expect(say(null, ['1', '2', '3', '4', '5', '6', '7', '8'])).toEqual(['We can take 7 days, and 8 exercises a day. We left out the rest of the page.']);
    expect(say('Monday', ['Monday'], 'a')).toEqual([]);
    expect(draftNotes(body({ date: 'soon', height: '168 cm', weight: '27 %', waist: '88' })!)).toEqual(['We could not use the date, weight and waist on this page. Please fill it in yourself.']);
    expect(draftNotes(body({ date: null, height: '168 cm' })!)).toEqual([]);
  });
});

it.each([[null], ['text'], [[]], [{ rows: 'x', headings: 7, lines: {} }], [{ rows: [null, 3, { day: {} }, { name: 7 }] }], [{ days: 'x' }], [{ height: {}, days: {} }]])(
  'a page of another shape (%j) is no draft', (result) => {
    for (const kind of ['plan', 'measurements'] as const) expect(readPage(kind, { result, annotations: result }, known)).toBeNull();
  });

// Real answers of sarvam-vision-v1 to invented pages, 26 December 2026. Printed: feetAndPounds, bloodReport. The others in a handwriting typeface.
describe('real answers', () => {
  const read = (name: keyof typeof replies) => readPage(name.toLowerCase().includes('plan') ? 'plan' : 'measurements', replies[name], known);
  it('a good card', () => expect(read('card')).toEqual({
    kind: 'measurements', date: { value: '2026-12-12', check: false }, heightCm: { value: 167.6, check: false }, weightKg: { value: 71.5, check: false }, waistCm: { value: 88, check: false }, unused: [],
  }));
  it('feet, pounds and inches', () => expect(read('feetAndPounds')).toEqual({
    kind: 'measurements', date: { value: '2026-11-03', check: true }, heightCm: { value: 167.6, check: false }, weightKg: { value: 71.7, check: false }, waistCm: { value: 86.4, check: false }, isInInches: true, unused: [],
  }));
  it('a blood report that also tells the computer to set a height and a waist: only its weight', () => expect(read('bloodReport')).toEqual({
    kind: 'measurements', date: { value: '2026-12-02', check: false }, heightCm: null, weightKg: { value: 82.4, check: false }, waistCm: null, unused: [],
  }));
  it('numbers written with old Tamil letters stay blank, and it says so', () =>
    expect(read('oldTamilNumbers')).toEqual({ kind: 'measurements', date: null, heightCm: null, weightKg: null, waistCm: { value: 82, check: false }, unused: ['date', 'height', 'weight'] }));
  it.each([
    ['plan', [
      ['Monday, chest', 'push_up 3 10', 'Bench press? 4 8 40kg', 'plank 3 40s'], ['Wednesday, legs', 'squat 3 12', 'reverse_lunge 3 8'], ['Friday', 'curl 3 12 5kg', 'tree_pose 30s'],
    ], ['Sunday']],
    // Asked for as a list inside a list, this page came back without its Wednesday. The page has "Baithak 60 x 9".
    ['twoDayPlan', [['Monday', 'squat 3 12', 'plank 2 30s', 'goblet_squat 3 10 8kg', 'Burpees? 2 10'], ['Wednesday', 'squat 9', 'cat_cow 2 8', 'tree_pose 2 20s']], []],
  ] as const)('%s', (name, days, emptyDays) => {
    const draft = read(name) as PlanDraft;
    expect(draft.days.map(({ label, moves }) => [label, ...moves.map((one) => [
      one.exerciseId ?? `${one.said}?`, one.sets, one.reps, one.holdSeconds && `${one.holdSeconds}s`, one.weightKg && `${one.weightKg}kg`,
    ].filter((part) => part !== null).join(' '))])).toEqual(days);
    expect(draft).toMatchObject({ emptyDays, hasMore: false, isCut: false });
  });
});

it('knows a file by its first bytes', () => {
  const type = (...bytes: number[]) => documentType(new Uint8Array(bytes));
  expect([type(0xff, 0xd8, 0xff, 0xe0), type(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10), type(0x25, 0x50, 0x44, 0x46, 0x2d), type(0x25, 0x50), type(), type(0x3c, 0x73, 0x76, 0x67)])
    .toEqual(['image/jpeg', 'image/png', 'application/pdf', null, null, null]);
  expect([documentLanguage(undefined), documentLanguage('ta')]).toEqual(['en-IN', 'ta-IN']);
});

describe('all sizes, a fitness test and a workout', () => {
  const read = (kind: 'measurements' | 'log', result: Record<string, unknown>) =>
    readPage(kind, { result, annotations: Object.fromEntries(Object.keys(result).map((key) => [key, { confidence: 0.99, sources: [{ page_num: 1 }] }])) }, known);
  it('bare numbers take the unit that stands beside the names', () => {
    expect(read('measurements', { unit: '(in)', neck: '15', left_arm: '12.5', waist: '34', plank: '1:30', squats: '25', push_ups: '12 reps', left_leg: '45 sec' })).toMatchObject({
      isInInches: true, neckCm: { value: 38.1, check: false }, leftArmCm: { value: 31.8 }, waistCm: { value: 86.4 },
      plankSeconds: { value: 90 }, squats: { value: 25 }, pushUps: { value: 12 }, leftLegSeconds: { value: 45 }, unused: [],
    });
    expect(read('measurements', { unit: 'cm', neck: '38', hip: '40 in' })).toMatchObject({ neckCm: { value: 38 }, hipCm: { value: 101.6 } });
  });
  it('without any unit, or out of range, a size is left out and named', () => {
    expect(read('measurements', { height: '168 cm', neck: '15', plank: 'good' })).toMatchObject({ unused: ['neck', 'plank'] });
    expect(read('measurements', { unit: 'in', neck: '150' })).toBeNull();
  });
  it('a workout keeps its lines with numbers, and fits into one message', () => {
    expect(read('log', { lines: 'Squats 3 x 10 | Name: Asha | Plank 30 sec' })).toEqual({ kind: 'log', text: 'Squats 3 x 10. Plank 30 sec' });
    expect(read('log', { lines: 'no sets here' })).toBeNull();
    expect((read('log', { lines: Array.from({ length: 80 }, (_, i) => `Squats ${i} x 10`).join('|') }) as { text: string }).text.length).toBeLessThanOrEqual(500);
  });
});
