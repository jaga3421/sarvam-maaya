import type { Ctx } from './ctx';
import { DomainError } from './errors';
import { lastBefore, saidMoves } from './facts';
import { EXERCISES } from './library/exercises';
import { spokenName } from './library/names';
import { numbersOf } from './numbers';
import { endedForPain, isAllDone, leftOutForPain } from './rest';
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
  /** Every set of every planned move was done. Only then may a line say so. */
  all?: true;
}

/** Null also when pain ended the last workout, or a move of it was left out: the fixed words are the only ones for that. */
export function lastTime(doc: UserDoc, ctx: Ctx, call: Pick<Call, 'kind' | 'workoutId'>): LastTime | null {
  if (!doc.profile) throw new DomainError('PROFILE_NEEDED');
  const workout = doc.workouts.find((item) => item.id === call.workoutId);
  const last = call.kind === 'pre_workout' && workout ? lastBefore(doc, workout) : undefined;
  if (!last || endedForPain(doc, last) || leftOutForPain(doc, last)) return null;
  const said = sayPastDay(last.date, localDate(ctx.now, doc.profile.timeZone));
  const day = /\d/.test(said) ? 'Last time' : said;
  if (last.state !== 'done') return { status: 'skipped', day, moves: [] };
  const moves = saidMoves(last);
  return {
    status: 'done', day, moves: moves.map(({ exerciseId, name }) => ({ exerciseId, name })),
    ...(moves[0] && { first: moves[0] }), ...(last.log?.felt && { felt: last.log.felt }), ...(isAllDone(last) && { all: true as const }),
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

const DONE = '{"status":"done","day":"Tuesday","moves":["wall push-ups","reverse lunges","floor presses"],"numbers":"wall push-ups: 3 sets: 9, 7 and 5 reps","felt":"hard","all":true}';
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

export const lineRules = (style: LineStyle): string => `You write what a warm gym buddy says, a friend and not a trainer, at the start of a phone call, about the last workout of the person.
Rules:
- One or two short spoken sentences, together at most 25 words. Speak to the person, the way people really talk.
- Use only the facts. Add nothing that is not in them: no other exercise, no part of the body, no tiredness or pain, no advice about water, food, sleep or rest, no question, no plan for today.
- Name the day as in the facts. "Last time" is not a day: say "last time".
- Write the names of the moves exactly as in the facts, in Latin letters, in every language.
- Numbers belong only to the move in "numbers". Write them as digits, right after the name of that move. You may leave them out.
- "3 sets: 9, 7 and 5 reps" is 3 sets. Say either all the reps, "9, 7, 5", and no word for sets, or only the sets, "3 sets". Never put the word for sets after the reps.
- "3 sets of 12" is 12 in each set: say the sets and the reps.
- "all": true means that they did the whole plan. Without it, never say that they finished, completed or did everything.
- "moves" is missing: say only that they did their workout.
- "felt" is how it felt. Without it, say nothing about how it was.
- status "skipped": the workout did not happen. Say it without blame.
- No greeting, no name of the person, no emoji, no brackets.
- Language: ${STYLES[style]}.
Reply only with JSON: {"line": string}. Sound like these examples, with the facts you get:
${[DONE, EASY, PLAIN, SKIPPED].map((facts, i) => `${facts} -> ${JSON.stringify({ line: EXAMPLES[style][i] })}`).join('\n')}`;

/** For a model: "right" alone could also mean correct, or a side. */
export const feltWords = (felt: Felt): string => (felt === 'right' ? 'just right' : felt);

export function lineInput(facts: LastTime): string {
  const { status, day, moves, first, felt } = facts;
  return JSON.stringify({
    status, day, ...(moves.length > 0 && { moves: moves.map(({ name }) => name) }),
    ...(first && { numbers: `${first.name}: ${first.amounts}` }), ...(felt && { felt: feltWords(felt) }), ...(facts.all && { all: true }),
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
/** The words for a set, a hold or a round of them. */
const SETS = 'sets?(?![a-z])|holds?(?![a-z])|times(?![a-z])|rounds?(?![a-z])|தடவ|முறை|செட்|ஹோல்ட்|ரவுண்ட்|बार(?![\\p{L}\\p{M}])|सेट|राउंड|होल्ड';
/** What stands between a number and the sets it counts: "2 good sets", "a couple of sets". Not "12 in each set". */
const COUNTS_SETS = new RegExp(`^[\\s-]*(?:(?!sec|செக|வினா|விநா|सेक)(?!(?:a|each|every|per|and|or|ஒவ்வொரு|हर|प्रति|और)(?![\\p{L}\\p{M}])|${SETS})[\\p{L}\\p{M}]+[\\s-]+){0,2}(?:${SETS})`, 'u');
const ONE_SET = new RegExp(`(?<![a-z])(?:a|another) (?:${SETS})`, 'u');
/** "The fourth set": the facts name no single one. */
const NTH_SET = new RegExp(`(?:(?<![a-z])(?:first|second|third|(?:four|fif|six|seven|eigh|nin|ten)th|last|final|\\d+(?:st|nd|rd|th))|ாவது|வது|முதல்|கடைசி|पहल(?:ा|े|ी)|दूसर(?:ा|े|ी)|तीसर(?:ा|े|ी)|चौथ(?:ा|े|ी)|आख़?िरी)[\\s-]+(?:${SETS})`, 'u');
/** "Once again" counts nothing. */
const AGAIN = /once (?:again|more)|one more time|एक बार फिर|फिर (?:से )?एक बार|இன்னொரு (?:தடவை|முறை)/gu;
const TWICE = /^(?:once|twice|thrice|double|triple)$/;
const FEELING = /(?<![a-z])(?:felt|feel|feeling)(?![a-z])|உணர்|இருந்த|लगा|महसूस/;
/** Health is not for this line: no pain, no part of the body, no advice. The names of the facts are taken out before. */
const HEALTH = new RegExp([
  'pain|hurt|injur|doctor|medic|tablet|(?<![a-z])pills?(?![a-z])|diet|protein|calor|weight|(?<![a-z])(?:sore|ache|aching|achy|stiff|cramp|strain|sprain|swoll|swell|numb|dizz|tired|exhaust|fatigue|sick|unwell)',
  'வலி|மருந்|மருத்|மாத்திரை|உளைச்ச|பிடிப்பு|சுளுக்|வீங்க|வீக்க|காய(?:ம்|த்)|சோர்வ|களைப்|டயர்ட்|மயக்க', 'दर्द|दवा|दवाई|डॉक्टर|गोली|चोट|मोच|सूजन|अकड़|खिंचाव|थक|चक्कर',
  // Parts of the body. "Come back" is not one.
  '(?<![a-z])(?:legs?|arms?|knees?|chest|shoulders?|abs|core|muscles?|hips?|necks?|wrists?|ankles?|elbows?|calf|calves|thighs?|glutes?|stomach|belly|hands?|feet|foot|head|heart|spine|body|(?:your|the|my|lower|upper) back)(?![a-z])',
  '(?<![\\p{L}\\p{M}])(?:கால(?:்|ு)|கை(?![\\p{L}\\p{M}])|கைய|கைக|முட்டி|மூட்டு|முதுக|தோள|இடுப்ப|கழுத்த|தசை|வயிற|வயிறு|நெஞ்ச|மார்ப|உடம்ப|உடல(?:்|ு)|தலை|தொடை)',
  '(?<![\\p{L}\\p{M}])(?:पैर|घुटन|कमर|पीठ|कंध|हाथ|गर्दन|छाती|सीन(?:ा|े)|पेट(?![\\p{L}\\p{M}])|टखन|जांघ|जाँघ|मांसपेश|शरीर|बदन|सिर(?![\\p{L}\\p{M}])|दिल(?![\\p{L}\\p{M}]))',
  // Advice.
  '(?<![a-z])(?:water|drink|hydrat|sleep|rest(?![a-z])|eat(?![a-z])|eating|food|meals?(?![a-z])|snack|stretch|should(?![a-z])|must(?![a-z])|remember|make sure)',
  'தண்ணி|தண்ணீ|குடி|தூக்க|தூங்க|சாப்ப|உணவு|ஓய்வ|ரெஸ்ட்', 'पानी|(?<![\\p{L}\\p{M}])(?:पी(?:जि|न|त|ओ|कर)|पिए|पिय|नींद|सोन(?:ा|े|ी)|सोइ|खान|खाए|खाइ|खाओ|भोजन|आराम)',
].join('|'), 'u');
/** Moves that are in no fact, and kinds of the known ones: "jump squats". */
const OTHER_MOVES = new RegExp([
  '(?<![a-z])(?:burpee|jump|jog|run(?![a-z])|running|walk|cycl|bik(?:e|ing)|swim|skipping|sprint|lung|crunch|sit ?up|pull ?up|chin ?up|push ?up|dead ?lift|climber|bench|treadmill|yoga|cardio|zumba|danc|dips?(?![a-z])|raises?(?![a-z])|kicks?(?![a-z])|twists?(?![a-z])|bridges?(?![a-z])|squat|plank|curl|press|rows?(?![a-z])|pose|dog(?![a-z])|warrior|cat(?![a-z])|cobra|surya|sumo|hammer|diamond|incline|wall(?![a-z])|goblet|bulgarian|pistol)',
  'பர்ப்|பர்பி|ஓட்ட|ஓடி|நடை|நடந்|யோகா|ஸ்குவாட்|ஸ்குவாட்ஸ்|புஷ்|பிளாங்க்|ப்ளாங்க்|லஞ்ச|தண்டால்|சைக்கிள்|நீச்சல்|ஸ்கிப்பிங்|ஜம்ப்', 'बर्पी|दौड़|(?<!\\p{L})योग|रनिंग|जॉगिंग|स्क्व|पुश|प्लैंक|प्लांक|लंज|दंड|बैठक|साइकिल|तैर|रस्सी|जंप',
].join('|'), 'u');
/** That everything was done, which only `all` can back. */
const ALL = /(?<![a-z])(?:finish|complet|all (?:of )?(?:it|the|your|that|those|sets|moves|exercises)|did (?:it|them) all|everything|every (?:single )?(?:set|rep|move|exercise)|whole|entire|full(?![a-z])|fully|100)|எல்லா|முழு|முடிச்ச|முடித்த|ஃபுல்|फुल|पूर(?:ा|े|ी)|(?<!\p{L})(?:सब(?![\p{L}\p{M}])|सभी|सार(?:ा|े|ी)|ख़?त्म)/u;
/** A finished workout that did not happen. */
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

/** The line without the names of the facts, so that "knee push-ups" is no knee. */
function withoutNames(line: string, facts: LastTime): string {
  const names = facts.moves.flatMap(({ exerciseId, name }) => [loose(name), ...NAMES.filter(({ id }) => id === exerciseId).map((one) => one.name)])
    .flatMap((name) => [name, name.replace(/(?:e(?=s$))?s$/, '')]).sort((a, b) => b.length - a.length);
  return names.reduce((rest, name) => rest.replaceAll(name, '#'), loose(line));
}

/**
 * Whether the line tells as many sets as there were. "6, 4 sets" for 6 and 4 reps does not, and neither does a part of the
 * reps. Reps are told all of them in their order, or as the one number that every set had, with the count of the sets.
 */
function isRightCount(lower: string, found: ReturnType<typeof numbersOf>, { first }: LastTime): boolean {
  if (ONE_SET.test(lower) && Number.parseInt(first?.amounts ?? '1') !== 1) return false;
  if (NTH_SET.test(lower)) return false;
  if (!first) return found.every(({ value, at, isWord }) => isWord && value === 1 && !COUNTS_SETS.test(after(lower, at)));
  const [count = 0, ...rest] = numbersOf(first.amounts).map(({ value }) => value);
  const reps = rest.length === count ? rest : Array.from({ length: count }, () => rest[0]!);
  const isCount = ({ value, at }: (typeof found)[number]) => TWICE.test(wordAt(lower, at)) || (COUNTS_SETS.test(after(lower, at)) && value > 0);
  const counts = found.filter(isCount);
  if (counts.some(({ value }) => value !== count)) return false;
  // "3, 2 sets" for 3 and 2 reps: the count is right only by chance.
  for (const one of counts) {
    const before = found.filter(({ at }) => at < one.at);
    let end = one.at;
    const run: number[] = [];
    for (const { value, at } of before.toReversed()) {
      if (!/^(?:[\s,]|and|और|மற்றும்)*$/.test(lower.slice(at + wordAt(lower, at).length, end))) break;
      run.unshift(value);
      end = at;
    }
    if (run.length > 0 && run.join() !== reps.join()) return false;
  }
  const told = found.filter((one) => !isCount(one) && !(one.isWord && one.value === 1)).map(({ value }) => value);
  if (told.length === 0 || told.join() === reps.join()) return true;
  return told.length === 1 && told[0] === reps[0] && new Set(reps).size === 1 && counts.length > 0;
}
const wordAt = (text: string, at: number): string => /^(?:\p{Nd}+|[\p{L}\p{M}]+)/u.exec(text.slice(at))?.[0] ?? '';
const after = (text: string, at: number): string => text.slice(at + wordAt(text, at).length);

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
  const plain = withoutNames(text, facts);
  if (HEALTH.test(plain)) return 'health';
  if (FELT.some(([felt, words]) => felt !== facts.felt && words.test(lower)) || (!facts.felt && FEELING.test(lower))) return 'felt';
  if (facts.status === 'skipped' && FINISHED.test(lower)) return 'finished';
  if (facts.status === 'done' && !facts.all && ALL.test(lower)) return 'all of it';

  const moves = movesIn(text);
  if (moves.some(({ exerciseId }) => !facts.moves.some((move) => move.exerciseId === exerciseId)) || OTHER_MOVES.test(plain)) return 'move';
  // "One" is also a plain word: "a good one", "ஒரு".
  const numbers = numbersOf(text).filter(({ value, isWord }) => !(isWord && value === 1));
  const allowed = new Set(facts.first ? numbersOf(facts.first.amounts).map(({ value }) => value) : []);
  // "12 3 sets" leaves open which is which.
  if (numbers.some(({ value }) => !allowed.has(value)) || /\d +\d/.test(text)) return 'number';
  const counting = lower.replace(AGAIN, (words) => ' '.repeat(words.length));
  if (!isRightCount(counting, numbersOf(counting), facts)) return 'number of sets';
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
  return { doc: { ...doc, calls: doc.calls.map((item) => (item === call ? { ...call, coachLine: { ...line, ...(call.coachLine?.tips && { tips: call.coachLine.tips }) } } : item)) }, result: true };
}

/** The line to say now, or an empty one: then the coach says what it always said. */
export function readyLine(doc: UserDoc, ctx: Ctx, call: Call): Pick<CoachLine, 'own' | 'english'> {
  const line = call.coachLine;
  return line && lineFacts(doc, ctx, call)?.key === line.madeFrom ? line : { own: '', english: '' };
}
