import { amountsIn, numbersOf } from './numbers';
import { addDays, weekday } from './time';
import type { LocalDate, LocalTime } from './types';
import type { DraftSet } from './voice-note';

// What the words of a person say by themselves: a yes, a day, a time, and which set is meant. It holds the model to them.

const plain = (words: string): string => words.normalize('NFC').toLowerCase().replace(/[\u2018\u2019]/g, '\'').replace(/\s+/g, ' ').trim();
const word = (pattern: string): RegExp => new RegExp(`(?<![a-z])(?:${pattern})(?![a-z])`);

/** [SPEAKER] A yes. */
const YES = 'yes|yeah|yep|yup|right|correct|perfect|exactly|ok|okay|fine|haan|haa|sahi|theek|thik|aama|aamaa|aamam|seri|sari|हाँ|हां|सही|ठीक|ஆமா|ஆமாம்|சரி';
/** [SPEAKER] What can stand beside it without another meaning. */
const BESIDE = 'it|that|this|they|is|are|was|were|that\'s|it\'s|all|everything|looks?|sounds?|now|good|great|very|so|please|thanks|thank|you|maaya|maya|save|done|hai|hain|ji|bilkul|tha|thaan|dhaan|irukku|है|हैं|जी|बिल्कुल|था|தான்|இருக்கு';
const ONLY_YES = new RegExp(`^(?:(?:${YES}|${BESIDE})(?: |$))+$`);
const ASKS = /\?|^(?:(?:ok|okay|fine|right|and|so|but|yes|hey|maaya|please) )*(?:(?:is|are|can|could|shall|should|what|what's|when|which|who|why|where|how|kya|kitn[aei]|kab|enna|eppo|evvalavu)|(?:was|were|did|do|does|would|will|may|am) (?:i|you|we|it|that|this|they|the|my|there))(?![a-z])/;

export const isQuestion = (words: string): boolean => ASKS.test(plain(words).replace(/,/g, ''));
/** The whole sentence is a yes. "Okay, when do I start?" is none. */
export function isYes(words: string): boolean {
  const text = plain(words).replace(/[,.!।;]+/g, ' ').replace(/ +/g, ' ').trim();
  return !isQuestion(text) && ONLY_YES.test(text) && text.split(' ').some((one) => YES.split('|').includes(one));
}

/** A clear wish for no workout today, which the model misses now and then. One move alone is something else. */
export const isSkip = (words: string): boolean =>
  /^(?:(?:ok|okay|fine|yes|no|then|hey|maaya|please|can you|can we|could you|let's|let us|lets|just|i want to|i would like to|i'd like to) )*skip(?: (?:it|today|(?:today's|the|my) workout|the workout of today))?(?: (?:please|today|for today))*[.!?]*$/
    .test(plain(words).replace(/,/g, ''));

/** Sets that somebody only thinks about. */
const PLANNED = word('want to|will|going to|gonna|should|shall|would|tomorrow|plan to|try to');
export const isOnlyPlanned = (words: string): boolean => PLANNED.test(plain(words)) || isQuestion(words);

// Days.

/** [SPEAKER] "Kal" is also tomorrow, but nobody has done sets tomorrow. */
const YESTERDAY = /(?<![a-z])(?:yesterday|last night|kal|nethu|netru|nettru|neththu)(?![a-z])|(?<!\p{L})कल(?![\p{L}\p{M}])|நேத்து|நேற்று/u;
const TODAY = /(?<![a-z])(?:today|tonight|aaj|innaikku|inniku|indru)(?![a-z])|आज|இன்னை|இன்று/;
const LONGER_AGO = /day before yesterday|(?<![a-z])(?:parson?|munthaa?naal|munthanethu)(?![a-z])|परसों|முந்தாநாள்|முந்தாநேத்து/;
/** "Harder than yesterday" and "not yesterday" are about today. */
const ONLY_BESIDE = /(?<![a-z])(?:than|as|like|not|after|since|from|unlike) (?:yesterday|last night|kal|nethu|netru)|(?<![a-z])kal (?:se|ki tarah)(?![a-z])|कल से/;
const NOT_DONE = /(?<![a-z])(?:missed|miss|skipped|skip|rest|rested|resting|day off|no workout|nothing|not|never|nahi|nahin|illa|illai)(?![a-z])|n't(?![a-z])|नही|இல்ல/;
const ABOUT_IT = /(?<![a-z])(?:was|were|felt|tha|irundhuchu)(?![a-z])|था/;

/** The day of the sets that somebody tells, when it is not today. */
export function dayTold(words: string): 'yesterday' | 'longer ago' | null {
  const text = plain(words);
  if (LONGER_AGO.test(text)) return 'longer ago';
  if (TODAY.test(text)) return null;
  return text.split(/[,.;!?।]|(?<![a-z])(?:and|but|so|then|now)(?![a-z])/).some((part) =>
    YESTERDAY.test(part) && !ONLY_BESIDE.test(part) && !NOT_DONE.test(part) && (!ABOUT_IT.test(part) || numbersOf(part).length > 0)) ? 'yesterday' : null;
}

/** [SPEAKER] From Monday on. */
const WEEKDAYS = [
  /monday|somvaa?r|सोमवार|திங்க/, /tuesday|mangalvaa?r|मंगलवार|செவ்வா/, /wednesday|budhvaa?r|बुधवार|புதன்/, /thursday|guruvaa?r|गुरुवार|வியாழ/,
  /friday|shukravaa?r|शुक्रवार|வெள்ளி/, /saturday|shanivaa?r|शनिवार|சனி/, /sunday|ravivaa?r|itvaa?r|रविवार|ஞாயிறு/,
];
const FAR = /day after tomorrow|(?<![a-z])(?:parson?|naalai ?marunaal|naalanniku|next week|next month|yesterday)(?![a-z])|परसों|நாளன்னை|நாளை மறுநாள்/;
const TOMORROW = /(?<![a-z])(?:tomorrow|kal|naalaikku|naalaiku|naalai)(?![a-z])|(?<!\p{L})कल(?![\p{L}\p{M}])|நாளை/u;

/** The day that somebody wants instead. "far" is one to which a workout cannot be moved. */
export function dayWanted(words: string, today: LocalDate): 'today' | 'tomorrow' | 'far' | null {
  const text = plain(words);
  const near = [today, addDays(today, 1)].map((date) => weekday(date) - 1);
  const named = WEEKDAYS.flatMap((pattern, day) => (pattern.test(text) ? [day] : []));
  if (FAR.test(text) || named.some((day) => !near.includes(day))) return 'far';
  if (TODAY.test(text) || /(?<![a-z])not (?:tomorrow|naalai)/.test(text)) return null;
  return TOMORROW.test(text) || (named.includes(near[1]!) && !named.includes(near[0]!)) ? 'tomorrow' : null;
}

// Times.

/** "In an hour", "30 minutes earlier", "ek ghante baad". [SPEAKER] */
const SPAN = '(?:hours?|minutes?|mins?)';
const RELATIVE = new RegExp([
  `(?<![a-z])(?:in|after|by) (?:[a-z0-9]+ ){1,4}?${SPAN}(?![a-z])`, `(?<![a-z])${SPAN} (?:later|earlier|before|more|from now)(?![a-z])`,
  `(?<![a-z])(?:push|delay|move|shift) it (?:back )?(?:[a-z0-9]+ ){1,3}?${SPAN}(?![a-z])`,
  '(?:ghant|minute|मिनट|घंट)[a-z\\p{L}\\p{M}]* (?:baad|pehle|बाद|पहले)', '(?:மணி ?நேர|நிமிஷ|நிமிட|mani ?ner|nimish)',
].join('|'), 'u');
const NOON = /(?<![a-z])(?:noon|midnight)(?![a-z])/;
/** A number of something else than the clock. */
const COUNTED = /^[\p{L}\p{M}\p{N}.,]+ (?:[a-z]+ )?(?:sets?|reps?|rounds?|times|minutes?|mins?|hours?|seconds?|kilos?|kg|days?|moves?|exercises?)(?![a-z])/u;

export function hasTime(words: string): boolean {
  const text = plain(words);
  return RELATIVE.test(text) || NOON.test(text) || hoursIn(text).length > 0;
}
const hoursIn = (text: string): number[] => numbersOf(text, true)
  .filter(({ at }) => !COUNTED.test(text.slice(at)) && !(/^do(?![a-z])/.test(text.slice(at)) && !/baje/.test(text)))
  .map(({ value }) => Math.floor(value >= 100 ? value / 100 : value));

/** Whether this time can come from these words. Every way to say the minutes is fine, but the hour must be there. */
export function saysTime(words: string, time: LocalTime): boolean {
  const text = plain(words);
  if (RELATIVE.test(text) || NOON.test(text)) return true;
  const [hour, minute] = time.split(':').map(Number) as [number, number];
  const fits = [hour % 12, ...(minute >= 30 ? [(hour + 1) % 12] : [])];
  return hoursIn(text).some((one) => one <= 24 && fits.includes(one % 12));
}

// Which set.

const UNIT = '(?<!(?:\\d|ty|teen|one|two|three|four|five|six|seven|eight|nine|ten|per|wait a|just a)[ -]?)';
/** [SPEAKER] */
const ORDINALS = [
  'first|1st|pehl[aei]|mudhal|पहल[ाेी]|முதல்', `${UNIT}second|2nd|doosr[aei]|dusr[aei]|rendavadhu|दूसर[ाेी]|ரெண்டாவது|இரண்டாவது`, 'third|3rd|teesr[aei]|moonavadhu|तीसर[ाेी]|மூணாவது|மூன்றாவது',
  'fourth|4th|chauth[aei]|naalavadhu|चौथ[ाेी]|நாலாவது|நான்காவது', 'fifth|5th', 'sixth|6th', 'seventh|7th', 'eighth|8th', 'ninth|9th', 'tenth|10th',
];
const LAST = 'last|final|aakhri|akhri|aakhiri|kadaisi|kadasi|आखिरी|आख़िरी|கடைசி';
const FEW = '(?: (two|2|three|3|do|teen|rendu|moonu)(?! (?:sets? )?(?:reps|kilos?|kg)))?';
const PLACE = new RegExp([
  `(?<before>second[- ]last|second[- ]to[- ]last|last but one)`, `(?<last>${LAST})${FEW}`, ...ORDINALS.map((one, i) => `(?<n${i}>${one})${i === 0 ? FEW : ''}`),
  '(?<all>(?:all|every|each|both)(?: (?:of them|the|my|three|two|four|sets?|were|was|one))|sabhi|ellaam|ellame|सभी|எல்லா)',
].map((one) => `(?<![a-z\\p{L}])(?:${one})(?![a-z])`).join('|'), 'gu');
/** Words that only look like a place. */
const NO_PLACE = /(?<![a-z])(?:first of all|at first|at last|last (?:time|week|night|month|year)|first(?:ly)?,? (?:i|we|let)(?![a-z]))/g;

interface Place { at: number; end: number; sets: number[] }
/** The sets that somebody names, by their place in a list of `count`. */
function placesIn(text: string, count: number): Place[] {
  return [...text.matchAll(PLACE)].map((match): Place => {
    const { groups = {}, index } = match;
    const few = match.slice(1).find((one) => one !== undefined && /^(?:two|2|do|rendu|three|3|teen|moonu)$/.test(one));
    const many = few === undefined ? 1 : /^(?:three|3|teen|moonu)$/.test(few) ? 3 : 2;
    const range = (from: number, length: number) => Array.from({ length }, (_, i) => from + i).filter((one) => one >= 0);
    const nth = ORDINALS.findIndex((_, i) => groups[`n${i}`] !== undefined);
    const sets = groups.all !== undefined ? range(0, count) : groups.before !== undefined ? [count - 2] : groups.last !== undefined ? range(count - many, many) : range(nth, many);
    return { at: index, end: index + match[0].length, sets };
  });
}

const amountOf = ({ reps, holdSeconds }: Pick<DraftSet, 'reps' | 'holdSeconds'>): number | null => reps ?? holdSeconds;

interface Amount { value: number; at: number }
/** The numbers of sets in a text: no weights, no counts, and none after "not". */
function saidAmounts(text: string): Amount[] {
  const found: Amount[] = [];
  let tens = -1;
  for (const { value, at, isWord } of numbersOf(text, true)) {
    const [before, rest] = [text.slice(0, at), text.slice(at)];
    const end = at + /^[\p{L}\p{M}\p{N}]+/u.exec(rest)![0].length;
    if (tens === at && isWord && value >= 1 && value < 10) {
      found.at(-1)!.value += value;
      tens = -1;
      continue;
    }
    if ((isWord && value === 1) || /^\d+(?:st|nd|rd|th)/.test(rest) || /^[\p{L}\p{M}\p{N}.,]+ (?:sets?|rounds?|times|kilos?|kg|किलो|கிலோ)(?![a-z])/u.test(rest)
      || /(?<![a-z])(?:not|instead of|from) $/.test(before)) continue;
    found.push({ value, at });
    tens = isWord && value >= 20 && value % 10 === 0 ? end + 1 : -1;
  }
  return found;
}

const TOGETHER = /^(?: (?:sets?|one))*(?:,| and| aur| &)+(?: the)? ?$/;
const REMOVED = word('remove|delete|drop|take out|take away|leave out|did not do|didn\'t do|hata do|hatao');
const MORE_SETS = /(?<![a-z])(?:another|one more|1 more|ek aur|innoru|innum oru) set(?![a-z])/;
const ONE_MORE = /(?<![a-z])(?:another|one more|1 more|ek aur|innoru|innum oru)(?! (?:thing|question|correction|change|mistake|point)(?![a-z]))(?![a-z])/;
const ONE_SET = /(?<![a-z])(?:(?:one|1|single|ek|oru) set(?!s)|(?:only|just) (?:one|1|once))(?![a-z])/;

/**
 * The sets of one move after a correction. `change` is what the model made of it: all sets, some of them or only the new one.
 * A set that was named changes, and the others stay as they are.
 */
export function correctSets(old: readonly DraftSet[], change: readonly DraftSet[], words: string, most: number): DraftSet[] {
  const text = plain(words).replace(NO_PLACE, ' ');
  const [one] = change;
  if (!one || old.length === 0) return [...change];
  const add = () => [...old, one].slice(0, most);
  if (change.length === 1 && MORE_SETS.test(text)) return add();
  const places = placesIn(text, old.length);
  const said = saidAmounts(text).filter(({ at }) => !places.some((place) => at >= place.at && at < place.end));
  // "First squats 9, 9, 9" tells all sets, and names none.
  const isList = places.length === 1 && change.length > 1 && said.filter(({ at }) => at > places[0]!.at).length >= change.length;
  if (places.length === 0 || isList) {
    if (change.length > 1 || ONE_SET.test(text) && !ONE_MORE.test(text)) return [...change];
    if (ONE_MORE.test(text)) return add();
    return old.length === 1 ? [one] : [...old.slice(0, -1), one];
  }
  const named = [...new Set(places.flatMap(({ sets }) => sets))].sort((a, b) => a - b);
  if (REMOVED.test(text) && said.length === 0) return change.length < old.length && named.length < old.length ? old.filter((_, i) => !named.includes(i)) : [...old];

  // "9 in the second and 7 in the last" has each number before its place, and all others have it behind.
  const isBefore = said.length > 0 && said[0]!.at < places[0]!.at && said.every(({ at }) => at < places.at(-1)!.at);
  /** "The first and the last one" have one number together. */
  const areJoined = (one: number, two: number) => TOGETHER.test(text.slice(places[one]?.end, places[two]?.at));
  const known = new Set(change.map(amountOf));
  const pick = (found: Amount[]) => (found.find(({ value }) => known.has(value)) ?? found[0])?.value ?? null;
  const amountFor = (k: number): number | null => {
    for (let i = k; isBefore ? i >= 0 : i < places.length; i += isBefore ? -1 : 1) {
      const [from, to] = isBefore ? [places[i - 1]?.end ?? 0, places[i]!.at] : [places[i]!.end, places[i + 1]?.at ?? text.length];
      const amount = pick(said.filter(({ at }) => at >= from && at < to).slice(isBefore ? -1 : 0));
      if (amount !== null) return amount;
      if (isBefore ? !areJoined(i - 1, i) : !areJoined(i, i + 1)) return null;
    }
    return null;
  };
  const next = [...old];
  places.forEach(({ sets }, k) => {
    const amount = amountFor(k);
    for (const at of sets) {
      if (at > next.length || at >= most) continue;
      const own = change.length === 1 ? one : change.length >= old.length ? change[at] : change.length === named.length ? change[named.indexOf(at)] : at === old.length - 1 ? change.at(-1) : undefined;
      const told = amount === null ? own : change.find((set) => amountOf(set) === amount) ?? (own && amountOf(own) !== null && amountOf(own) !== amountOf(old[at] ?? own) ? own : withAmount(old[at] ?? one, amount));
      if (told) next[at] = told;
    }
  });
  return next;
}

const withAmount = (set: DraftSet, amount: number): DraftSet =>
  ({ ...set, ...(set.holdSeconds !== null ? { holdSeconds: amount } : { reps: Number.isInteger(amount) ? amount : null }), check: false });

/** The words about one move, when a sentence corrects several of them. */
export function wordsAbout(words: string, names: readonly string[], others: readonly string[]): string {
  const text = plain(words);
  const find = (list: readonly string[]) => list.map((name) => plain(name).replace(/s$/, '')).filter(Boolean).map((name) => text.indexOf(name)).filter((at) => at >= 0);
  const [own, rest] = [Math.min(...find(names)), find(others)];
  if (!Number.isFinite(own) || rest.length === 0) return text;
  // A part begins where the sentence with its move begins.
  const startOf = (at: number) => [...text.slice(0, at).matchAll(/[,.;!?]|(?<![a-z])(?:and|but|then|aur)(?![a-z])/g)].at(-1)?.index ?? 0;
  const after = rest.filter((at) => at > own);
  return text.slice(rest.some((at) => at < own) ? startOf(own) : 0, after.length > 0 ? Math.max(own, startOf(Math.min(...after))) : text.length);
}

/** Whether a number of these sets is in the words themselves. */
export function saysAmount(words: string, amounts: readonly number[]): boolean {
  const said = amountsIn(words);
  return amounts.some((amount) => said.has(amount));
}
