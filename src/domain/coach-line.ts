import type { Ctx } from './ctx';
import { DomainError } from './errors';
import { lastBefore, saidMoves } from './facts';
import { EXERCISES } from './library/exercises';
import { spokenName } from './library/names';
import { numbersOf } from './numbers';
import { localDate, sayPastDay } from './time';
import type { Call, CoachLine, Felt, Id, LanguageChoice, UserDoc } from './types';

// The one sentence about the last workout that a language model writes for the coach. It works only from words that our
// code made: no name, no note and nothing else that a person typed. What comes back is said only if it passes the check.

/** The styles that were tried. Everybody else hears English, as in the rest of the call. */
export type LineStyle = 'en' | 'ta' | 'ta_mix' | 'hi' | 'hi_mix';

export interface LastTime {
  status: 'done' | 'skipped';
  /** "Yesterday", "Thursday", or "Last time" when it is a week or more ago. */
  day: string;
  moves: { exerciseId: string; name: string }[];
  /** The numbers of the first move alone. With more, a number could end up at the wrong move. */
  first?: { exerciseId: string; name: string; amounts: string };
  felt?: Felt;
}

export function lastTime(doc: UserDoc, ctx: Ctx, call: Pick<Call, 'kind' | 'workoutId'>): LastTime | null {
  if (!doc.profile) throw new DomainError('PROFILE_NEEDED');
  const workout = doc.workouts.find((item) => item.id === call.workoutId);
  const last = call.kind === 'pre_workout' && workout ? lastBefore(doc, workout) : undefined;
  if (!last) return null;
  const said = sayPastDay(last.date, localDate(ctx.now, doc.profile.timeZone));
  const day = /\d/.test(said) ? 'Last time' : said;
  if (last.state !== 'done') return { status: 'skipped', day, moves: [] };
  const moves = saidMoves(last);
  return {
    status: 'done', day, moves: moves.map(({ exerciseId, name }) => ({ exerciseId, name })),
    ...(moves[0] && { first: moves[0] }), ...(last.log?.felt && { felt: last.log.felt }),
  };
}

export const styleOf = ({ code, mix }: LanguageChoice): LineStyle =>
  code === 'ta' ? (mix ? 'ta_mix' : 'ta') : code === 'hi' ? (mix ? 'hi_mix' : 'hi') : 'en';

export const madeFrom = (facts: LastTime, style: LineStyle): string => JSON.stringify([style, facts]);

const STYLES: Record<LineStyle, string> = {
  en: 'simple Indian English',
  ta: 'everyday spoken Tamil, in Tamil script. Never formal or literary Tamil',
  ta_mix: 'Tanglish: everyday spoken Tamil in Tamil script, with common English words such as workout, set and super in Latin letters. Never formal or literary Tamil',
  hi: 'everyday spoken Hindi, in Devanagari. Say "aap"',
  hi_mix: 'Hinglish: everyday spoken Hindi in Devanagari, with common English words such as workout, set and super in Latin letters. Say "aap"',
};

const DONE = '{"status":"done","day":"Tuesday","moves":["wall push-ups","reverse lunges","floor presses"],"numbers":"wall push-ups: sets of 9, 7 and 5","felt":"hard"}';
const EASY = '{"status":"done","day":"Yesterday","moves":["downward dog"],"numbers":"downward dog: 2 holds of 25 seconds","felt":"easy"}';
const PLAIN = '{"status":"done","day":"Saturday","moves":["child\u2019s pose","shoulder presses"],"numbers":"child\u2019s pose: 1 hold of 40 seconds"}';
const SKIPPED = '{"status":"skipped","day":"Sunday"}';
/** For `DONE`, `EASY`, `PLAIN` and `SKIPPED`. The model copies the tone of these, so a speaker must check them. */
const EXAMPLES: Record<LineStyle, [done: string, easy: string, plain: string, skipped: string]> = {
  en: [
    'On Tuesday you did wall push-ups, 9, 7 and 5, then reverse lunges and floor presses. It felt hard, and you still did it all.',
    'Yesterday you held downward dog 2 times for 25 seconds, and it felt easy. Lovely.',
    'On Saturday you did child’s pose for 40 seconds, then shoulder presses. Well done.',
    'Sunday\'s workout did not happen, and that is okay. We start again now.',
  ],
  ta: [
    'செவ்வாய்க்கிழமை wall push-ups 9, 7, 5 பண்ணீங்க, அப்புறம் reverse lunges, floor presses. கஷ்டமா இருந்தாலும் எல்லாத்தையும் முடிச்சிட்டீங்க.',
    'நேத்து downward dog 2 தடவை 25 செகண்ட் பண்ணீங்க, ஈஸியா இருந்துச்சு. ரொம்ப நல்லது.',
    'சனிக்கிழமை child’s pose 40 செகண்ட் பண்ணீங்க, அப்புறம் shoulder presses. நல்லா பண்ணீங்க.',
    'ஞாயிற்றுக்கிழமை பயிற்சி நடக்கல, பரவாயில்லை. இப்போ திரும்ப ஆரம்பிக்கலாம்.',
  ],
  ta_mix: [
    'Tuesday wall push-ups 9, 7, 5 பண்ணீங்க, அப்புறம் reverse lunges, floor presses. Hard-ஆ இருந்தாலும் full-ஆ முடிச்சிட்டீங்க, super!',
    'நேத்து downward dog 2 தடவை 25 seconds பண்ணீங்க, easy-ஆ இருந்துச்சு. Super!',
    'Saturday child’s pose 40 seconds பண்ணீங்க, அப்புறம் shoulder presses. Super!',
    'Sunday workout miss ஆயிடுச்சு, பரவாயில்லை. இப்போ திரும்ப start பண்ணலாம்.',
  ],
  hi: [
    'मंगलवार को आपने wall push-ups 9, 7 और 5 किए, फिर reverse lunges और floor presses। मुश्किल था, फिर भी आपने सब पूरा किया।',
    'कल आपने downward dog 2 बार 25 सेकंड तक किया, और आसान लगा। बहुत बढ़िया।',
    'शनिवार को आपने child’s pose 40 सेकंड तक किया, फिर shoulder presses। बहुत बढ़िया।',
    'रविवार की कसरत नहीं हो पाई, कोई बात नहीं। अब फिर से शुरू करते हैं।',
  ],
  hi_mix: [
    'Tuesday को आपने wall push-ups 9, 7 और 5 किए, फिर reverse lunges और floor presses। Hard था, फिर भी आपने पूरा किया, super!',
    'कल आपने downward dog 2 बार 25 seconds किया, और easy लगा। Super!',
    'Saturday को आपने child’s pose 40 seconds किया, फिर shoulder presses। Super!',
    'Sunday का workout miss हो गया, कोई बात नहीं। अब फिर से start करते हैं।',
  ],
};

export const lineRules = (style: LineStyle): string => `You write what a warm workout coach says at the start of a phone call, about the last workout of the person.
Rules:
- One or two short spoken sentences, together at most 25 words. Speak to the person, the way people really talk.
- Use only the facts. Add nothing that is not in them: no advice, no question, no plan for today.
- Name the day as in the facts. "Last time" is not a day: say "last time".
- Write the names of the moves exactly as in the facts, in Latin letters, in every language.
- Numbers belong only to the move in "numbers". Write them as digits, right after the name of that move. You may leave them out.
- "moves" is missing: say only that they did their workout.
- "felt" is how it felt. Without it, say nothing about how it was.
- status "skipped": the workout did not happen. Say it without blame.
- No greeting, no name of the person, no emoji, no brackets.
- Language: ${STYLES[style]}.
Reply only with JSON: {"line": string}. Sound like these examples, with the facts you get:
${[DONE, EASY, PLAIN, SKIPPED].map((facts, i) => `${facts} -> ${JSON.stringify({ line: EXAMPLES[style][i] })}`).join('\n')}`;

export function lineInput(facts: LastTime): string {
  const { status, day, moves, first, felt } = facts;
  return JSON.stringify({
    status, day, ...(moves.length > 0 && { moves: moves.map(({ name }) => name) }),
    ...(first && { numbers: `${first.name}: ${first.amounts}` }), ...(felt && { felt: felt === 'right' ? 'just right' : felt }),
  });
}

const MOST_LETTERS = 200;
const OTHER_SCRIPT: Record<'en' | 'ta' | 'hi', RegExp> = {
  en: /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u,
  ta: /[^\p{Script=Latin}\p{Script=Tamil}\p{Script=Common}\p{Script=Inherited}]/u,
  hi: /[^\p{Script=Latin}\p{Script=Devanagari}\p{Script=Common}\p{Script=Inherited}]/u,
};
const DAYS: [day: string, words: RegExp][] = [
  ['Today', /(?<![a-z])today|இன்னை|இன்று|आज/], ['Yesterday', /yesterday|நேத்|நேற்று|(?<!\p{L})कल(?![\p{L}\p{M}])/u],
  ['Monday', /monday|திங்க|सोमवार/], ['Tuesday', /tuesday|செவ்வா|मंगलवार/], ['Wednesday', /wednesday|புத|बुधवार/],
  ['Thursday', /thursday|வியா|गुरुवार|गुरूवार|बृहस्पति/], ['Friday', /friday|வெள்ளி|शुक्रवार/], ['Saturday', /saturday|சனி|शनिवार/],
  ['Sunday', /sunday|ஞாயி|रविवार|इतवार/],
];
const FELT: [felt: Felt, words: RegExp][] = [
  ['hard', /(?<![a-z])(?:hard|tough|difficult|challenging)|கஷ்ட|கடின|मुश्किल|कठिन/], ['easy', /(?<![a-z])(?:easy|easily)|ஈஸி|சுலப|எளி|आसान/],
];
/** A number that counts sets. */
const COUNTED = /(\d+) *(?:sets?(?![a-z])|holds?(?![a-z])|times|rounds?|தடவ|முறை|செட்|बार|सेट)/g;
const FEELING = /(?<![a-z])(?:felt|feel|feeling)(?![a-z])|உணர்|இருந்த|लगा|महसूस/;
/** Health is not for this line, and neither is a finished workout that did not happen. */
const HEALTH = /pain|hurt|injur|doctor|medic|diet|protein|calor|weight|வலி|மருத்|दर्द|दवा|डॉक्टर/;
const FINISHED = /(?<![a-z])(?:finish|complet|done|did (?!not|n.t)|great job|good job|well done|nailed|crush)|முடிச்ச|செஞ்ச|பண்ணீங்க|पूरा|पूरी|(?<!\p{L})किया/u;

const loose = (text: string): string => text.toLowerCase().replace(/[\u2018\u2019]/g, '\'').replace(/[-\u2010-\u2015]/g, ' ');
/** Every name a move can have in a line, the longest first, so that "goblet squats" is not "squats". */
const NAMES = EXERCISES
  .flatMap(({ id, name }) => [...new Set([spokenName(id), name].map(loose).flatMap((one) => [one, one.replace(/(?:e(?=s$))?s$/, '')]))].map((one) => ({ id, name: one })))
  .sort((a, b) => b.name.length - a.name.length);

function movesIn(line: string): { exerciseId: string; at: number; end: number }[] {
  let rest = loose(line);
  const found: { exerciseId: string; at: number; end: number }[] = [];
  for (const { id, name } of NAMES) {
    for (let at = rest.indexOf(name); at >= 0; at = rest.indexOf(name)) {
      found.push({ exerciseId: id, at, end: at + name.length });
      rest = rest.slice(0, at) + '#'.repeat(name.length) + rest.slice(at + name.length);
    }
  }
  return found;
}

/** Why a line is not backed by the facts, for the test script, or null when it is. */
export function problemWith(line: string, facts: LastTime, style: LineStyle): string | null {
  const text = line.normalize('NFC').trim();
  const lower = text.toLowerCase();
  const script = style.startsWith('ta') ? 'ta' : style.startsWith('hi') ? 'hi' : 'en';
  if (text.length < 10 || text.length > MOST_LETTERS) return 'length';
  if (!/^[\p{L}\p{M}\p{Nd}\p{Join_Control} ,.!;:'\u2018\u2019\u2013\u2014|।-]+$/u.test(text)) return 'signs';
  if (OTHER_SCRIPT[script].test(text) || (script !== 'en' && !(script === 'ta' ? /\p{Script=Tamil}{2}/u : /\p{Script=Devanagari}{2}/u).test(text))) return 'script';
  if ((text.match(/[.!।|]+(?:\s|$)/g) ?? []).length > 3) return 'sentences';

  if (DAYS.some(([day, words]) => day !== facts.day && words.test(lower))) return 'day';
  if (HEALTH.test(lower)) return 'health';
  if (FELT.some(([felt, words]) => felt !== facts.felt && words.test(lower)) || (!facts.felt && FEELING.test(lower))) return 'felt';
  if (facts.status === 'skipped' && FINISHED.test(lower)) return 'finished';

  const moves = movesIn(text);
  if (moves.some(({ exerciseId }) => !facts.moves.some((move) => move.exerciseId === exerciseId))) return 'move';
  // "One" is also a plain word: "a good one", "ஒரு".
  const numbers = numbersOf(text).filter(({ value, isWord }) => !(isWord && value === 1));
  const allowed = new Set(facts.first ? numbersOf(facts.first.amounts).map(({ value }) => value) : []);
  // "12 3 sets" leaves open which is which.
  if (numbers.some(({ value }) => !allowed.has(value)) || /\d +\d/.test(text)) return 'number';
  const count = /^(\d+) (?:set|hold)/.exec(facts.first?.amounts ?? '')?.[1];
  if (count && [...lower.matchAll(COUNTED)].some(([, said]) => said !== count)) return 'number of sets';
  // "10, 8 and 6" is one group. It belongs to the move that is nearest to either end of it.
  const groups: { at: number; end: number }[] = [];
  for (const { at } of numbers) {
    const open = groups.at(-1);
    if (open && !moves.some((move) => move.at > open.end && move.at < at)) open.end = at;
    else groups.push({ at, end: at });
  }
  for (const { at, end } of groups) {
    const distance = (move: { at: number; end: number }) => (move.at > end ? move.at - end : at - move.end);
    const nearest = moves.toSorted((a, b) => distance(a) - distance(b))[0];
    if (nearest?.exerciseId !== facts.first?.exerciseId) return 'place of a number';
  }
  return null;
}

/** The line when every part of it is backed by the facts, else null. Better no line than a wrong one. */
export const checkLine = (line: string, facts: LastTime, style: LineStyle): string | null =>
  (problemWith(line, facts, style) === null ? line.normalize('NFC').trim() : null);

/** What a line for this call would be made from, or null when there is nothing to tell. */
export function lineFacts(doc: UserDoc, ctx: Ctx, call: Pick<Call, 'kind' | 'workoutId'>): { facts: LastTime; style: LineStyle; key: string } | null {
  const facts = lastTime(doc, ctx, call);
  if (!facts || !doc.profile) return null;
  const style = styleOf(doc.profile.language);
  return { facts, style, key: madeFrom(facts, style) };
}

/** Keeps the line with a call that nobody has answered yet, if it is still true. Else the document stays as it is. */
export function keepLine(doc: UserDoc, ctx: Ctx, callId: Id, line: CoachLine): { doc: UserDoc; result: boolean } {
  const call = doc.calls.find((item) => item.id === callId);
  if (!call || (call.state !== 'scheduled' && call.state !== 'ringing') || lineFacts(doc, ctx, call)?.key !== line.madeFrom) return { doc, result: false };
  return { doc: { ...doc, calls: doc.calls.map((item) => (item === call ? { ...call, coachLine: line } : item)) }, result: true };
}

/** The line to say now, or an empty one: then the coach says what it always said. */
export function readyLine(doc: UserDoc, ctx: Ctx, call: Call): Pick<CoachLine, 'own' | 'english'> {
  const line = call.coachLine;
  return line && lineFacts(doc, ctx, call)?.key === line.madeFrom ? line : { own: '', english: '' };
}
