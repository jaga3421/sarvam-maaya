import { cutAtDays, isRest, numberIn, weekdayIn } from './day-headings';
import { EXERCISES } from './library/exercises';
import { EXTRA_FIELDS, type ExtraField, SIZES, TESTS } from './library/sizes';
import type { LanguageCode, LocalDate, Measurement } from './types';
import { CM_PER_INCH } from './units';
import { matchMove } from './voice-note';

// Turns what the document service copied from a page into a draft of a form. Everything on the page is only data: it can
// fill boxes that a person then checks, and nothing else.

export const DOCUMENT_TYPES = ['image/jpeg', 'image/png', 'application/pdf'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export const DOCUMENT_KINDS = ['measurements', 'plan', 'log'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const DOCUMENT_PAGES = 3;

export interface Read<T> { value: T; check: boolean }
export type MeasurementsDraft = Partial<Record<Exclude<ExtraField, 'waistCm'>, Read<number>>> & {
  kind: 'measurements';
  /** Null when there is none that can be used. Then it is today. */
  date: Read<LocalDate> | null;
  heightCm: Read<number> | null; weightKg: Read<number> | null; waistCm: Read<number> | null;
  /** The tape measure of the page was in inches. */
  isInInches?: true;
  /** What the page has and we could not use, such as "date" or "left arm". */
  unused: string[];
};
export interface PlanMove {
  /** Null when we do not know the move. */
  exerciseId: string | null; said: string; check: boolean;
  sets: number | null; reps: number | null; holdSeconds: number | null; weightKg: number | null;
}
export interface PlanDraft {
  kind: 'plan'; days: { label: string; moves: PlanMove[] }[];
  /** Days on the page without any exercise here, such as "Wednesday". An empty name is a day whose heading we do not know. */
  emptyDays: string[];
  /** The page has more lines with an exercise than there are here. */
  hasMore: boolean;
  /** It was more than a plan can take, so we left out the rest. */
  isCut: boolean;
}
/** What was done, line by line as it stands on the page. The same reader as for a typed note makes sets out of it. */
export interface LogPageDraft { kind: 'log'; text: string }
export type DocumentDraft = MeasurementsDraft | PlanDraft | LogPageDraft;

/** What the service copied, and how sure it is of each value. Nothing about their shape is certain. */
export interface CopiedPage { result: unknown; annotations: unknown }

const SURE = 0.8;
export const MOST = { days: 7, moves: 8, words: 40, value: 60, text: 10_000, /** So that it fits into one message of the chat. */ log: 500 };
const BODY = { height: [120, 230], weight: [30, 250] } as const;
export const PLAN = { sets: [1, 5], reps: [1, 50], seconds: [5, 180], weightKg: [0.5, 200] } as const;

const isIn = (value: number, [least, most]: readonly [number, number]): boolean => value >= least && value <= most;
const oneDecimal = (value: number): number => Math.round(value * 10) / 10;

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Loose) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The service was sure, and could point at the place on the page. */
function isSure(note: unknown): boolean {
  const { confidence, sources } = record(note);
  return typeof confidence === 'number' && confidence >= SURE && list(sources).length > 0;
}

/** One line of plain text, or nothing. */
const words = (value: unknown, most: number): string =>
  typeof value === 'string' ? [...value.normalize('NFC').replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()].slice(0, most).join('').trim() : '';

/** Where the ten digits start in each script. */
const ZEROS = [0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66];
const westernDigits = (text: string): string =>
  text.replace(/\p{Nd}/gu, (digit) => {
    const code = digit.codePointAt(0)!;
    const zero = ZEROS.find((start) => code >= start && code < start + 10);
    return zero === undefined ? digit : String(code - zero);
  });

type Quantity = 'length' | 'weight';
const UNITS: { quantity: Quantity | null; name: string; size: number; words: string[] }[] = [
  { quantity: 'length', name: 'cm', size: 1, words: [
    'cm', 'cms', 'centimeter', 'centimeters', 'centimetre', 'centimetres',
    'सेमी', 'सेंमी', 'सेमि', 'सेंटीमीटर', 'सेंटिमीटर', 'सेन्टीमीटर', 'செமீ', 'செமி', 'சென்டிமீட்டர்', 'சென்டிமீட்டர்கள்', 'సెంమీ', 'సెమీ', 'సెంటీమీటర్లు', 'సెంటీమీటర్',
    'সেমি', 'সেমিঃ', 'সেন্টিমিটার', 'সেণ্টিমিটাৰ', 'চেমি', 'ছেমি', 'চেণ্টিমিটাৰ', 'સેમી', 'સેમિ', 'સેન્ટીમીટર', 'સેન્ટિમીટર', 'ಸೆಂಮೀ', 'ಸೆಮೀ', 'ಸೆಂಟಿಮೀಟರ್',
    'സെമീ', 'സെമി', 'സെന്റിമീറ്റർ', 'ਸੈਮੀ', 'ਸੈਂਮੀ', 'ਸੈਂਟੀਮੀਟਰ', 'ସେମି', 'ସେମୀ', 'ସେଣ୍ଟିମିଟର',
  ] },
  { quantity: 'length', name: 'm', size: 100, words: ['m', 'mtr', 'mtrs', 'meter', 'meters', 'metre', 'metres'] },
  { quantity: 'length', name: 'ft', size: 30.48, words: ['ft', 'feet', 'foot', "'"] },
  { quantity: 'length', name: 'in', size: 2.54, words: ['in', 'ins', 'inch', 'inches', '"', "''"] },
  { quantity: 'weight', name: 'kg', size: 1, words: [
    'kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms',
    'किलो', 'किग्रा', 'केजी', 'किलोग्राम', 'किलोग्रॅम', 'கிலோ', 'கிகி', 'கேஜி', 'கிலோகிராம்', 'కిలో', 'కిలోలు', 'కిగ్రా', 'కేజీ', 'కేజీలు', 'కిలోగ్రాములు',
    'কেজি', 'কিলো', 'কিগ্রা', 'কিলোগ্রাম', 'কিলোগ্ৰাম', 'કિલો', 'કિગ્રા', 'કેજી', 'કિલોગ્રામ', 'ಕೆಜಿ', 'ಕಿಲೋ', 'ಕಿಗ್ರಾಂ', 'ಕಿಲೋಗ್ರಾಂ',
    'കിലോ', 'കിഗ്രാം', 'കെജി', 'കിലോഗ്രാം', 'ਕਿਲੋ', 'ਕਿਗ੍ਰਾ', 'ਕਿਲੋਗ੍ਰਾਮ', 'କିଲୋ', 'କେଜି', 'କିଗ୍ରା', 'କିଲୋଗ୍ରାମ',
  ] },
  { quantity: 'weight', name: 'lb', size: 0.45359237, words: ['lb', 'lbs', 'pound', 'pounds'] },
  // A blood value or a share of the body is never a height or a weight.
  { quantity: null, name: 'other', size: 0, words: ['%', 'mg', 'g', 'mcg', 'ng', 'ml', 'dl', 'iu', 'mmol', 'mmhg', 'bpm', 'kcal'] },
];
const unitKey = (word: string): string => word.normalize('NFC').replace(/[.\u200c\u200d]/g, '');
const UNIT_OF = new Map(UNITS.flatMap((unit) => unit.words.map((word) => [unitKey(word), unit] as const)));

/**
 * The amount in cm or kg. It is doubtful when it has no unit that we know, or when the text has another number beside it.
 * Null when there is no number, or when its unit measures something else.
 */
function readAmount(text: string, quantity: Quantity): (Read<number> & { hasUnit: boolean }) | null {
  const clean = westernDigits(text).toLowerCase().replace(/[\u2018\u2019\u2032\u00b4`]/g, "'").replace(/[\u201c\u201d\u2033]/g, '"')
    .replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2').replace(/([\p{L}\p{M}])\.\s?(?=\p{L})/gu, '$1');
  const parts = [...clean.matchAll(/(\d+(?:\.\d+)?)\s*([\p{L}\p{M}][\p{L}\p{M}.\u200c\u200d]*|'{1,2}|"|%)?/gu)].map(([, number, word]) => ({
    number: Number(number), unit: word ? UNIT_OF.get(unitKey(word)) : undefined,
  }));
  if (parts.some(({ unit }) => unit && unit.quantity !== quantity)) return null;

  const amounts: { value: number; unit: string }[] = [];
  let [check, bare] = [false, 0];
  for (let i = 0; i < parts.length; i++) {
    const { number, unit } = parts[i]!;
    if (!unit) {
      bare++;
      continue;
    }
    const next = parts[i + 1];
    const small = unit.name === 'ft' ? { name: 'in', size: 2.54, most: 12 } : unit.name === 'm' ? { name: 'cm', size: 1, most: 100 } : null;
    // "5 ft 6" is 5 feet and 6 inches.
    if (small && next && (next.unit ? next.unit.name === small.name : true) && Number.isInteger(number) && next.number < small.most) {
      amounts.push({ value: number * unit.size + next.number * small.size, unit: unit.name });
      i++;
    } else {
      // Many people write 5.6 ft for 5 feet and 6 inches.
      if (unit.name === 'ft' && !Number.isInteger(number)) check = true;
      amounts.push({ value: number * unit.size, unit: unit.name });
    }
  }
  const [first] = amounts;
  if (!first) return parts.length === 1 ? { value: parts[0]!.number, check: true, hasUnit: false } : null;
  // The same amount in a second unit is fine, and it may be rounded. Two numbers in one unit are two amounts.
  const differs = amounts.some((one) => amounts.some((other) =>
    Math.abs(one.value - other.value) > (one.unit === other.unit ? 0 : first.value * 0.02)));
  return { value: first.value, check: check || bare > 0 || differs, hasUnit: true };
}

function readBody(page: CopiedPage, field: keyof typeof BODY, isFar: (value: number) => boolean = () => false): Read<number> | null {
  const amount = readAmount(words(record(page.result)[field], MOST.value), field === 'weight' ? 'weight' : 'length');
  if (!amount) return null;
  const value = oneDecimal(amount.value);
  if (!isIn(value, BODY[field])) return null;
  return { value, check: amount.check || !isSure(record(page.annotations)[field]) || isFar(value) };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const two = (value: number): string => String(value).padStart(2, '0');

function toDate(year: number, month: number, day: number): LocalDate | null {
  const full = year < 100 ? 2000 + year : year;
  const isReal = month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(full, month, 0)).getUTCDate();
  return isReal ? `${full}-${two(month)}-${two(day)}` : null;
}

/** The day first, as in India. A date that could also have the month first is doubtful. */
function parseDate(text: string): Read<LocalDate> | null {
  const clean = westernDigits(text).toLowerCase();
  const sure = (value: LocalDate | null) => (value ? { value, check: false } : null);
  const iso = /(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(clean);
  if (iso) return sure(toDate(Number(iso[1]), Number(iso[2]), Number(iso[3])));
  const named = /(?<!\d)(\d{1,2})(?:st|nd|rd|th)?[\s,.\-/]*([a-z]{3,9})[\s,.'\-/]*(\d{4}|\d{2})(?!\d)/.exec(clean);
  if (named) return sure(toDate(Number(named[3]), MONTHS.indexOf(named[2]!.slice(0, 3)) + 1, Number(named[1])));
  const american = /([a-z]{3,9})[\s,.]*(\d{1,2})(?:st|nd|rd|th)?[\s,.]+(\d{4})(?!\d)/.exec(clean);
  if (american) return sure(toDate(Number(american[3]), MONTHS.indexOf(american[1]!.slice(0, 3)) + 1, Number(american[2])));
  const numbers = /(?<!\d)(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(\d{4}|\d{2})(?!\d)/.exec(clean);
  if (!numbers) return null;
  const [first, second, year] = numbers.slice(1).map(Number) as [number, number, number];
  if (second > 12) return sure(toDate(year, first, second));
  const value = toDate(year, second, first);
  return value ? { value, check: first <= 12 && first !== second } : null;
}

function readDate(page: CopiedPage, today: LocalDate): Read<LocalDate> | null {
  const date = parseDate(words(record(page.result).date, MOST.value));
  const oldest = `${Number(today.slice(0, 4)) - 2}${today.slice(4)}`;
  if (!date || date.value > today || date.value < oldest) return null;
  return { value: date.value, check: date.check || !isSure(record(page.annotations).date) };
}

export interface Known { today: LocalDate; last: Measurement | null }

/** A size of the tape measure. Inches and cm are both likely, so without a unit beside it or for the whole page it is left out. */
function readSize(page: CopiedPage, key: string, range: readonly [number, number], pageUnit: number | null): (Read<number> & { isInInches: boolean }) | null {
  const text = words(record(page.result)[key], MOST.value);
  const amount = readAmount(text, 'length');
  if (!amount || (!amount.hasUnit && pageUnit === null)) return null;
  const value = oneDecimal(amount.hasUnit ? amount.value : amount.value * pageUnit!);
  if (!isIn(value, range)) return null;
  const isInInches = amount.hasUnit ? /["\u201d]|(?<![a-z])in/i.test(text) : pageUnit === CM_PER_INCH;
  return { value, check: (amount.hasUnit && amount.check) || !isSure(record(page.annotations)[key]), isInInches };
}

/** A count or seconds. "1:30" and "1 min" are 90 and 60 seconds. */
function readTest(page: CopiedPage, key: string, range: readonly [number, number]): Read<number> | null {
  const text = westernDigits(words(record(page.result)[key], MOST.value)).toLowerCase();
  const [, minutes, seconds] = /^(\d{1,2}):(\d{2})(?!\d)/.exec(text) ?? /^(\d{1,2}) ?m(?:in)?[a-z.]*(?: ?(\d{1,2}) ?s[a-z.]*)?$/.exec(text) ?? [];
  const [, alone] = /^(\d{1,4})(?: ?(?:s|secs?|seconds?|reps?|times|nos?)\.?)?$/.exec(text) ?? [];
  const value = minutes !== undefined ? Number(minutes) * 60 + Number(seconds ?? 0) : alone !== undefined ? Number(alone) : null;
  return value !== null && isIn(value, range) ? { value, check: !isSure(record(page.annotations)[key]) } : null;
}

function readMeasurements(page: CopiedPage, { today, last }: Known): MeasurementsDraft {
  const unit = words(record(page.result).unit, MOST.value).toLowerCase();
  const pageUnit = /inch|(?<![a-z])ins?(?![a-z])|["\u201d]/.test(unit) ? CM_PER_INCH : /(?<![a-z])cms?(?![a-z])|centi/.test(unit) ? 1 : null;
  const read = {
    date: readDate(page, today),
    heightCm: readBody(page, 'height', (value) => last !== null && Math.abs(value - last.heightCm) > 2),
    weightKg: readBody(page, 'weight', (value) => last !== null && Math.abs(value - last.weightKg) > last.weightKg * 0.1),
  };
  const sizes = SIZES.map(({ field, key, name, range }) => ({ field, key, name, read: readSize(page, key, range, pageUnit) }));
  const tests = TESTS.map(({ field, key, name, range }) => ({ field, key, name, read: readTest(page, key, range) }));
  const extras = Object.fromEntries([...sizes, ...tests].flatMap(({ field, read: one }) => (one ? [[field, { value: one.value, check: one.check }]] : [])));
  const fields = [['date', read.date], ['height', read.heightCm], ['weight', read.weightKg]] as const;
  const unused = fields.flatMap(([field, value]) => (value === null && words(record(page.result)[field], MOST.value) ? [field] : []));
  const lost = [...sizes, ...tests].flatMap(({ key, name, read: one }) => (one === null && words(record(page.result)[key], MOST.value) ? [name.split(',')[0]!.toLowerCase()] : []));
  return {
    kind: 'measurements', ...read, waistCm: null, ...extras, ...(sizes.some(({ read: one }) => one?.isInInches) && { isInInches: true as const }), unused: [...unused, ...lost],
  };
}

function readMove(raw: Loose, notes: Loose): PlanMove | null {
  const said = words(raw.name, MOST.words);
  if (!said) return null;
  const { exerciseId, check: isNameUnsure } = matchMove(said, []);
  let check = isNameUnsure || !isSure(notes.name);
  const number = (field: 'sets' | 'reps' | 'seconds'): number | null => {
    const value = raw[field];
    if (value === null || value === undefined) return null;
    const isFine = typeof value === 'number' && Number.isInteger(value) && isIn(value, PLAN[field]);
    if (!isFine || !isSure(notes[field])) check = true;
    return isFine ? value : null;
  };
  const sets = number('sets');
  let [reps, holdSeconds] = [number('reps'), number('seconds')];
  // A move is counted or held. "Plank 3 x 30" could be either, so the person is asked.
  const measure = EXERCISES.find(({ id }) => id === exerciseId)?.measure;
  if (measure === 'hold' && reps !== null) [reps, check] = [null, true];
  if (measure === 'reps' && holdSeconds !== null) [holdSeconds, check] = [null, true];

  const load = words(raw.weight, MOST.value);
  const amount = readAmount(load, 'weight');
  const weightKg = amount && isIn(oneDecimal(amount.value), PLAN.weightKg) ? oneDecimal(amount.value) : null;
  if (load && (weightKg === null || amount?.check || !isSure(notes.weight))) check = true;
  return { exerciseId, said, check, sets, reps, holdSeconds, weightKg };
}

interface Heading { text: string; key: string; number: number | null; isRest: boolean }

/** Two spellings of one day have the same key, so "1" is "Day 1" and "WED" is "Wednesday". */
function readHeading(value: unknown): Heading | null {
  const text = words(value, MOST.words);
  if (!text) return null;
  const clean = westernDigits(text).toLowerCase();
  const number = numberIn(clean);
  return { text, key: weekdayIn(clean) ?? (number === null ? clean : `Day ${number}`), number, isRest: isRest(clean) };
}

/** Each day in a text that may have more than one, such as "Monday, Wednesday" or "Mon / Thu push". */
function readHeadings(text: string): Heading[] {
  const pieces = cutAtDays(westernDigits(text.normalize('NFC')).toLowerCase());
  return (pieces.length > 1 ? pieces : [text]).flatMap((piece) => readHeading(piece) ?? []);
}

/** With "Sunday" and then "Rest" on the next line, the Sunday is free. */
const joinRest = (headings: Heading[]): Heading[] =>
  headings.map((heading, i) => {
    const next = headings[i + 1];
    return next?.isRest && !DAY_NAMES.test(next.key) ? { ...heading, isRest: true } : heading;
  });

const DAY_NAMES = /^(?:Day \d+|[A-Z][a-z]+day)$/;
const parts = (value: unknown): string[] =>
  typeof value === 'string' ? value.slice(0, MOST.text).split(/[|\n]/).filter((part) => /\p{L}/u.test(part)) : [];

/** The days on the page that have no exercise in the table. The service can end a list too early and say nothing. */
function findEmptyDays(headings: Heading[], found: Heading[], hasAllLines: boolean): string[] {
  const left = found.map(({ key }) => key);
  const alone = headings.filter(({ key, isRest: isFree }) => {
    const at = left.indexOf(key);
    if (at >= 0) left.splice(at, 1);
    return at < 0 && !isFree;
  });
  // A heading that was read in two ways is one day. That counts only when no line is missing.
  const spare = hasAllLines ? left.length : 0;
  const missing = alone.slice(spare).map(({ key }) => (DAY_NAMES.test(key) ? key : ''));
  // From "Day 1" and "Day 3" it is plain that there is a Day 2, even when its heading was not read.
  const numbers = [...headings, ...found].flatMap(({ key, number }) => (key.startsWith('Day ') && number !== null ? [number] : []));
  const [least, most] = [Math.min(...numbers), Math.max(...numbers)];
  const gaps = most - least < MOST.days ? Array.from({ length: Math.max(0, most - least) }, (_, i) => least + i).filter((day) => !numbers.includes(day)) : [];
  return [...new Set([...missing, ...gaps.map((day) => `Day ${day}`)])].slice(0, MOST.days);
}

function readPlan(page: CopiedPage): PlanDraft {
  const [result, annotations] = [record(page.result), record(page.annotations)];
  const notes = list(annotations.rows);
  const days: { heading: Heading | null; moves: PlanMove[] }[] = [];
  list(result.rows).forEach((raw, i) => {
    const [row, note] = [record(raw), record(notes[i])];
    const move = readMove(row, note);
    if (!move) return;
    const heading = readHeading(row.day);
    const day = days.at(-1);
    if (day && (heading ?? day.heading)?.key === day.heading?.key) {
      // Under which day it belongs is a guess when its own is not there.
      day.moves.push(heading || !day.heading ? move : { ...move, check: true });
    } else days.push({ heading, moves: [move] });
  });
  const found = days.flatMap(({ heading }) => (heading ? readHeadings(heading.text) : []));
  const [lines, moves] = [parts(result.lines).length, days.reduce((sum, day) => sum + day.moves.length, 0)];
  // Fewer lines than exercises can also mean that the lines were not separated, and then they prove nothing.
  const hasAllLines = lines === moves;
  const read = parts(result.headings).flatMap(readHeadings);
  const headings = hasAllLines ? joinRest(read) : read;
  const labelOf = (heading: Heading | null) => (heading && /^\W*\p{Nd}+\W*$/u.test(heading.text) ? heading.key : (heading?.text ?? ''));
  return {
    kind: 'plan',
    days: days.slice(0, MOST.days).map((day) => ({ label: labelOf(day.heading), moves: day.moves.slice(0, MOST.moves) })),
    emptyDays: findEmptyDays(headings, found, hasAllLines),
    hasMore: lines > moves,
    isCut: days.length > MOST.days || days.some((day) => day.moves.length > MOST.moves),
  };
}

/** The draft for one page, or null when nothing on it can be used. It never throws. */
export function readPage(kind: DocumentKind, page: CopiedPage, known: Known): DocumentDraft | null {
  if (kind === 'plan') {
    const plan = readPlan(page);
    return plan.days.length > 0 ? plan : null;
  }
  if (kind === 'log') {
    const text = parts(record(page.result).lines).map((line) => words(line, MOST.words * 2)).filter((line) => /\p{Nd}/u.test(line)).join('. ');
    return text ? { kind: 'log', text: [...text].slice(0, MOST.log).join('') } : null;
  }
  const draft = readMeasurements(page, known);
  return draft.heightCm || draft.weightKg || EXTRA_FIELDS.some((field) => draft[field]) ? draft : null;
}

const join = (names: string[]): string => names.join(', ').replace(/, ([^,]+)$/, ' and $1');

/** What the page has and the draft does not, in words. A loss must never be silent, so every place that shows a draft shows these. */
export function draftNotes(draft: DocumentDraft): string[] {
  if (draft.kind === 'measurements') {
    return draft.unused.length > 0 ? [`We could not use the ${join(draft.unused)} on this page. Please fill it in yourself.`] : [];
  }
  if (draft.kind === 'log') return [];
  const { emptyDays, hasMore, isCut } = draft;
  return [
    ...(emptyDays.length > 0 ? [`We found no exercises for ${join(emptyDays.map((day) => day || 'another day'))}. Please check the page.`] : []),
    // A missing day already says it.
    ...(hasMore && emptyDays.length === 0 ? ['We may have missed some exercises. Please check the page.'] : []),
    ...(isCut ? [`We can take ${MOST.days} days, and ${MOST.moves} exercises a day. We left out the rest of the page.`] : []),
  ];
}

/** By the first bytes, because the name and the header of a file can say anything. */
export function documentType(bytes: Uint8Array): DocumentType | null {
  const starts = (...first: number[]) => first.every((byte, i) => bytes[i] === byte);
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  return starts(0x25, 0x50, 0x44, 0x46, 0x2d) ? 'application/pdf' : null;
}

/** The language that the person chose. The page may still have others. */
export const documentLanguage = (code: LanguageCode | undefined): string => `${code ?? 'en'}-IN`;

const text = (what: string) => ({
  type: 'string', description: `${what} Copy it as written on the page, with its unit. Leave it out if it is not there. Do not calculate or convert.`,
});
const count = (what: string) => ({ type: 'number', description: `${what} Copy the number as written. Leave it out if it is not there. Do not calculate.` });

/** The only fields that are ever asked for. Names, findings, medicines and blood values are not among them. */
export const DOCUMENT_SCHEMAS: Record<DocumentKind, object> = {
  measurements: { type: 'object', properties: {
    date: text('The date on which the body was measured.'), height: text('Body height.'), weight: text('Body weight.'), 
    unit: text('The unit of the body sizes, as printed beside their names or at the top, such as in or cm.'),
    ...Object.fromEntries([...SIZES, ...TESTS].map(({ key, about }) => [key, text(`${about} If there are more columns with dates, take the newest one that is filled in.`)])),
  } },
  log: { type: 'object', properties: {
    lines: { type: 'string', description: 'Every exercise that was done, with all its numbers: sets, repetitions, seconds and weight, copied as written and separated by |. If the page has more than one date, take only the newest one. Leave out names of people. Null if there is none.' },
  } },
  // A list can end too early without a word, and a list inside a list did. So it is one flat table, and the two texts
  // before it are there to compare it with.
  plan: { type: 'object', properties: {
    headings: { type: 'string', description: 'Every day heading on the page, copied as written and separated by |. If a day has only a word such as rest beside or below it, copy that word too, right after the day. Null if there is none.' },
    lines: { type: 'string', description: 'Every line of the page that has an exercise, from the first to the last, copied as written and separated by |.' },
    rows: {
      type: 'array', description: 'One row for every exercise on the whole page, under all day headings, from the first to the last.', items: { type: 'object', properties: {
        day: { type: 'string', description: 'The day heading above the exercise, as written. Null if there is none.' },
        name: { type: 'string', description: 'Only the name of the exercise, without its numbers, as written.' },
        sets: count('How many sets. In 3 x 8 it is 3.'),
        reps: count('Repetitions in one set. In 3 x 8 it is 8.'),
        seconds: count('Seconds to hold in one set. In 30 sec x 2 it is 30, and the sets are 2.'),
        weight: text('The weight to lift.'),
      } },
    },
  } },
};
