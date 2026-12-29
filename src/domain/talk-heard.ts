import { amountsIn, numbersOf } from './numbers';
import { painWords } from './pain-words';
import { addDays, weekday } from './time';
import type { LocalDate, LocalTime } from './types';
import { type DraftEntry, type DraftSet, matchMove, MOST } from './voice-note';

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

/** [SPEAKER] The whole sentence says that nothing hurts. */
const NO = 'no|nope|nah|nahi|nahin|illa|illai|नहीं|नही|இல்ல|இல்லை';
const NOTHING_HURTS = 'nothing (?:hurts?|is hurting)|(?:there is |i have )?no pain|(?:it|that) (?:does not|doesn\'t|did not|didn\'t) hurt|(?:koi |kuch )?dard nahin?(?: hai)?|vali illai?|(?:कोई )?दर्द (?:नहीं|नही)(?: है)?|வலி (?:இல்லை|இல்ல)';
const CALM = 'thanks|thank you|maaya|really|at all|not at all|nothing|i am fine|i\'m fine|i am okay|i\'m okay|all good|everything is fine';
const ONLY_NO = new RegExp(`^(?:(?:${NOTHING_HURTS}|${NO}|${CALM})(?: |$))+$`.normalize('NFC'));
const HAS_NO = new RegExp(`(?:^| )(?:${NO})(?: |$)`.normalize('NFC'));
const HAS_NO_PAIN = new RegExp(`(?:^| )(?:${NOTHING_HURTS})(?: |$)`.normalize('NFC'));
/** A denial that adds nothing else: "no pain" says it by itself, and a bare "no" only right after the question. */
export function denies(words: string): 'pain' | 'bare' | null {
  const text = plain(words).replace(/[,.!।;]+/g, ' ').replace(/ +/g, ' ').trim();
  if (isQuestion(words) || !ONLY_NO.test(text)) return null;
  return HAS_NO_PAIN.test(text) ? 'pain' : HAS_NO.test(text) ? 'bare' : null;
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

export const saysToday = (words: string): boolean => TODAY.test(plain(words));

/** Whether tomorrow was said now or in the turns before. "Today" in the words of now counts more than an old "tomorrow". */
export function isTomorrowSaid(words: string, before: readonly string[], today: LocalDate): boolean {
  const says = (text: string) => dayWanted(text, today) === 'tomorrow' || (TOMORROW.test(plain(text)) && !/(?<![a-z])not (?:tomorrow|naalai)/.test(plain(text)));
  if (says(words)) return true;
  return !TODAY.test(plain(words).replace(/(?<![a-z])not (?:today|tonight)(?![a-z])/g, ' ')) && before.some(says);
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

// Short answers, which say nothing without the question before them.

/** [SPEAKER] What can stand between the numbers of sets. */
const BETWEEN = /^(?:and|aur|then|phir|apram|appuram|of|the|a|um|uh|just|only|it|was|were|i|did|reps?|seconds?|secs?|sets?|rounds?|times?|x|baar|और|फिर|बार|रेप्स?|सेट|सेकंड|सेकेंड|அப்புறம்|தடவை|செட்|செகண்ட்|விநாடி|வினாடி)$/;
const COUNT = /^(?:sets?|rounds?|times|x|baar|सेट|बार|செட்|தடவை)$/;
/** The sets in an answer with nothing but numbers, in the order in which they were said: "10 and 8", "three sets of ten". */
export function setsAlone(words: string): number[] | null {
  const tokens = plain(words).replace(/(\d)x(\d)/g, '$1 x $2').match(/\d+(?:\.\d+)?|[\p{L}\p{M}]+/gu) ?? [];
  const amounts: { value: number; isWord: boolean }[] = [];
  /** How many sets were said, and whether the number of each comes after it. */
  let count: { value: number; isBefore: boolean } | null = null;
  let isTens = false;
  for (const [i, token] of tokens.entries()) {
    const [found] = numbersOf(token, true);
    if (!found) {
      if (!BETWEEN.test(token)) return null;
      isTens = false;
      continue;
    }
    const last = amounts.at(-1);
    if (isTens && last && found.isWord && found.value >= 1 && found.value < 10) last.value += found.value;
    else amounts.push({ ...found });
    isTens = found.isWord && found.value >= 20 && found.value % 10 === 0;
    const [next, after] = tokens.slice(i + 1);
    // "Ten times" alone is ten, and "three times ten" is three sets.
    if (next !== undefined && COUNT.test(next) && !(/^(?:times|baar|बार|தடவை)$/.test(next) && !(after !== undefined && numbersOf(after, true).length > 0))) {
      if (count) return null;
      count = { value: amounts.pop()!.value, isBefore: amounts.length === 0 };
    }
  }
  const values = amounts.map(({ value }) => value);
  if (values.length === 0 || values.some((one) => !Number.isInteger(one)) || values.length > MOST.sets) return null;
  if (count === null || count.value === values.length) return values;
  return values.length === 1 && Number.isInteger(count.value) && count.value >= 1 && count.value <= MOST.sets ? Array.from({ length: count.value }, () => values[0]!) : null;
}

const HAS_COUNT = /(?<![a-z])(?:sets?|rounds?|x|times|baar)(?![a-z])|\dx\d|सेट|बार|செட்|தடவை/;
/** Numbers alone, one for each of several moves. "Three sets of ten" is not that. */
export const amountsAlone = (words: string): number[] | null => (HAS_COUNT.test(plain(words)) ? null : setsAlone(words));

/** [SPEAKER] What can stand beside the effort in a sentence about nothing else. "Not" is missing here on purpose. */
const BESIDE_EFFORT = /^(?:it|that|this|today|the|a|bit|little|my|workout|session|was|were|is|felt|feels|really|very|so|quite|pretty|too|all|just|about|for|me|yes|okay|ok|and|oh|wow|today's|it's|that's|bahut|kaafi|romba|konjam|tha|thi|irundhuchu|irundhudhu|था|थी|बहुत|काफी|काफ़ी|आज|ரொம்ப|இருந்துச்சு|இருந்தது|இன்னைக்கு)$/;
const EFFORT = /^(?:hard|tough|difficult|challenging|brutal|killer|intense|easy|light|simple|right|mushkil|kathin|kashtam|kashtama|aasa?an|sulabam|sulabama|theek|thik|मुश्किल|कठिन|आसान|ठीक|கஷ்டமா|கஷ்டம்|கடினமா|சுலபமா|எளிதா)$/;
/** Whether the words tell how hard it was, and nothing else. */
export function isOnlyEffort(words: string): boolean {
  const tokens = plain(words).match(/[\p{L}\p{M}\p{N}']+/gu) ?? [];
  return !isQuestion(words) && tokens.some((one) => EFFORT.test(one)) && tokens.every((one) => EFFORT.test(one) || BESIDE_EFFORT.test(one));
}

/** The moves of ours that a sentence names, with the words that name them. */
export function movesIn(sentence: string, today: readonly string[]): { exerciseId: string; said: string }[] {
  const words = plain(sentence).replace(/(?<![a-z])in a row(?![a-z])/g, ' ').match(/[\p{L}\p{M}\p{N}'-]+/gu) ?? [];
  const found: { exerciseId: string; said: string }[] = [];
  for (let at = 0; at < words.length; at++) {
    for (const length of [4, 3, 2, 1]) {
      if (at + length > words.length) continue;
      const said = words.slice(at, at + length).join(' ');
      const { exerciseId, check } = matchMove(said, today);
      if (!exerciseId || check) continue;
      if (!found.some((one) => one.exerciseId === exerciseId)) found.push({ exerciseId, said });
      at += length - 1;
      break;
    }
  }
  return found;
}

const ASKS_NUMBER = /how (?:many|much|long)|(?<![a-z])(?:numbers?|reps?|sets?|kitn[aei]|ethana|ethanai|evvalavu|evlo)(?![a-z])|कितन|எத்தன|எவ்வளவு/;
export const asksNumber = (question: string): boolean => ASKS_NUMBER.test(plain(question));

/** [SPEAKER] A question about how many sets there were, and not about the numbers of each one. */
const ASKS_COUNT = /(?:how many|(?<![a-z])(?:kitn[aei]|ethana|ethanai|evlo)|कितन[\p{L}\p{M}]*|எத்தன[\p{L}\p{M}]*) (?:sets?|rounds?|सेट|செட்)(?![a-z])/u;
/** "3" after "How many sets?" is how many there were, and no set of three. */
export const isOnlyCount = (question: string, words: string): boolean =>
  ASKS_COUNT.test(plain(question)) && setsAlone(plain(words).replace(/(?<![a-z])(?:sets?|rounds?)(?![a-z])|सेट|செட்/g, ' '))?.length === 1;

const ASKS_PAIN = /(?<![a-z])(?:hurts?|hurting|pains?|sore|aches?|dizzy|faint|dard|vali)(?![a-z])|दर्द|வலி/;
const ASKS_HOW = /(?<![a-z])(?:feel|feels|feeling|breath[a-z]*|anything wrong|how are you)(?![a-z])|(?<![a-z])(?:are|is) (?:you|everything|your [a-z]+)(?: (?:still|feeling|doing))* (?:fine|ok|okay|alright|all right|well|good|better)(?![a-z])/;
/** What a bare "yes" says yes to: a pain for sure, maybe one, or nothing of that kind. */
export function yesTo(question: string): 'pain' | 'maybe pain' | null {
  const text = plain(question);
  return painWords(text) || ASKS_PAIN.test(text) ? 'pain' : ASKS_HOW.test(text) ? 'maybe pain' : null;
}

/** The amounts in the order of the words, when both have the same ones. */
export function inOrderOf(words: string, sets: readonly DraftSet[]): DraftSet[] {
  const text = plain(words);
  const [amounts, said] = [sets.map(amountOf), saidAmounts(text).map(({ value }) => value)];
  if (sets.length < 2 || said.length !== amounts.length || placesIn(text, sets.length).length > 0) return [...sets];
  const left = [...sets];
  const sorted = said.flatMap((amount) => {
    const at = left.findIndex((one) => amountOf(one) === amount);
    return at < 0 ? [] : left.splice(at, 1);
  });
  return sorted.length === sets.length ? sorted : [...sets];
}

const REMOVED = word('remove|delete|drop|take out|take away|leave out|did not do|didn\'t do|hata do|hatao');
const NOT_REMOVED = /(?<![a-z])(?:don't|do not|never|not) (?:remove|delete|drop|take|leave)(?![a-z])/;
/** What comes after these words stays on the card: "remove the squats, keep the push-ups". */
const KEPT = /(?<![a-z])(?:keep|only|just|but|except|i did(?! not)(?![a-z'])|did (?:the|my|do)(?![a-z]))(?![a-z])/;
/** These need a reading of the whole sentence: "remove the squats, the push-ups are right", "I did not do the squats well". */
const NOT_PLAIN = word('well|properly|fully|fine|good|right|correct|ok|okay|stay|stays|leave|with|instead|rakho|rakhna');
const REMOVED_AFTER = word('hata do|hatao');
/** The moves of the card that somebody wants to have out of it, as a whole: "remove the plank". */
export function movesOut(words: string, ids: readonly string[]): string[] {
  const text = plain(words);
  if (!REMOVED.test(text) || NOT_REMOVED.test(text) || isQuestion(words) || saidAmounts(text).length > 0 || placesIn(text, MOST.sets).length > 0) return [];
  if (NOT_PLAIN.test(text.replace(/^(?:ok|okay|right|good|fine)(?![a-z])/, ' ').replace(REMOVED, ' '))) return [];
  let named = words;
  if (KEPT.test(text)) {
    if (REMOVED_AFTER.test(text)) return [];
    named = text.slice(text.search(REMOVED));
    const kept = named.search(KEPT);
    if (kept > 0) named = named.slice(0, kept);
  }
  return movesIn(named, ids).map(({ exerciseId }) => exerciseId).filter((id) => ids.includes(id));
}

/** A set of zero did not happen. A move that has nothing else is left out. */
export const withoutZeros = (entries: readonly DraftEntry[]): DraftEntry[] => entries.flatMap((entry) => {
  const sets = entry.sets.filter((set) => amountOf(set) !== 0);
  return sets.length === 0 && entry.sets.length > 0 ? [] : [{ ...entry, sets }];
});

/** [SPEAKER] Words that name a set and no move: "the last one", "it", "sorry, the second set". */
const ONLY_SET = /^(?:the|a|my|it|that|this|was|were|is|no|not|sorry|actually|i|mean|wait|one|ones|two|three|sets?|reps?|last|final|first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|\d+)$/;
const TOO = word('also|too|as well|additionally|bhi|kooda');
/** Whether a name that is no move of ours means a set of the card. "Actually I also did burpees" does not. */
export const namesOnlySet = (said: string, words: string): boolean =>
  !TOO.test(plain(words)) && (plain(said).match(/[\p{L}\p{M}\p{N}']+/gu) ?? []).every((one) => ONLY_SET.test(one));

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
  const places = placesIn(text, old.length);
  const said = saidAmounts(text).filter(({ at }) => !places.some((place) => at >= place.at && at < place.end));
  // Only the new set is added, also when the model wrote down all sets, and wrote them wrong.
  if (MORE_SETS.test(text) || (ONE_MORE.test(text) && places.length === 0)) {
    const [amount, another] = said;
    if (amount && !another) return [...old, change.find((set) => amountOf(set) === amount.value) ?? withAmount({ ...one, weightKg: null }, amount.value)].slice(0, most);
    if (change.length === 1) return [...old, one].slice(0, most);
  }
  // "First squats 9, 9, 9" tells all sets, and names none.
  const isList = places.length === 1 && change.length > 1 && said.filter(({ at }) => at > places[0]!.at).length >= change.length;
  if (places.length === 0 || isList) {
    if (change.length > 1 || ONE_SET.test(text)) return [...change];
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
