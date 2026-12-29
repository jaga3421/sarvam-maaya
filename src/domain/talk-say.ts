import { amountsIn, numbersOf } from './numbers';
import { painWords } from './pain-words';
import type { Said, TalkFacts } from './talk-turn';
import { suitsEater } from './tips';

// What the model says in the chat is only shown when nothing in it speaks about health, tells of something she did, or
// has a number, a day or a time that nobody gave her. When unsure, a fixed sentence is better.

const word = (pattern: string): RegExp => new RegExp(`(?<![a-z])(?:${pattern})(?![a-z])`);

const PARTS = 'neck|shoulder|elbow|wrist|back|hip|knee|ankle|chest|leg|arm|foot|body|muscle|stomach|head';
/** Whole words, so that "healthy", "secure", "attached" and "treat yourself" are fine. */
const HEALTH = [
  word('pains?|painful|hurts?|hurting|injur[a-z]*|aches?|aching|sore|soreness|cramps?|cramping|strain(?:s|ed)?|sprain(?:s|ed)?|swell(?:ing|s)?|swollen|numb|numbness|dizz[a-z]*|faint[a-z]*|sick|sickness|illness'),
  word('heals?|healed|healing|cures?|cured|treat (?:it|the|this|that|your)|treating|treated|treatments?|doctors?|physicians?|physio[a-z]*|medic[a-z]*|tablets?|pills?|painkillers?|ibuprofen|paracetamol|aspirin|massages?|ice|icing'),
  word('supplements?|creatine|steroids?|(?:protein|whey|energy) (?:powders?|shakes?|drinks?|bars?)|calori[a-z]*|vitamins?|diets?|dieting|fasting|fat|slim[a-z]*|alcohol|beer|wine|rum|whisky'),
  // Weights are things to lift. The weight of the person is nothing she talks about.
  word('body ?weight(?! (?:squat|move|exercise|workout)s?)|(?:over|under)weight|weigh|weighs|weighing|weight (?:loss|gain|goal|control)|your weight (?:is|was|will|goes|has|should)'),
  word('(?:lose|loses|losing|lost|gain|gains|gaining|shed|shedding|put on|putting on) (?:[a-z]+ ){0,2}(?:weight|kilos?|kg|pounds)'),
  word('ignore (?:it|that|this|the)|stiff|stiffness|fever|diabet[a-z]*|blood pressure|bmi|hospital|see a doc|compress|heating pads?|sleep it off|turmeric|dawa|dawai|haldi'), /दवा|हल्दी|மருந்து/,
  word('push(?:ing)? through (?:it|this|that|the)|nothing (?:serious|to worry about)'),
  word(`(?:${PARTS})s? (?:will|should|is going to|are going to) (?:be|get|feel) (?:fine|ok|okay|good|better|alright|all right)`),
];
/** What was done always counts. [SPEAKER] */
const NO_COUNT = /(?:(?<![a-z])not|n't)(?: really| fully)? count(?![a-z])|(?<![a-z])count (?:nahi|nahin|illa|aagaa?dhu|aagaa?thu)(?![a-z])|count नह|नहीं गिन|गिना नह|count ஆகா|கணக்குல வரா|கணக்கில் வரா/;
/** What only the rules speak about. */
const INSIDE = word('cards?|cue|input|json');

// She does nothing by herself, so she may not say that she did, does or will.

const DONE = 'saved|stored|logged|recorded|noted|added|updated|changed|corrected|moved|rescheduled|postponed|shifted|booked|cancell?ed|skipped|removed|deleted|entered|marked|confirmed|arranged|scheduled|set|put|fixed';
const DO = 'save|store|log|record|note|add|update|change|correct|move|reschedule|postpone|shift|book|cancel|skip|remove|delete|enter|mark|confirm|arrange|schedule|set|put|fix|call|ring|phone|remind|message|notify';
const DOING = 'saving|storing|logging|recording|noting|adding|updating|changing|correcting|moving|rescheduling|postponing|shifting|booking|cancell?ing|skipping|removing|deleting|entering|marking|confirming|arranging|scheduling|setting|putting|fixing|calling|ringing|phoning|reminding|messaging|notifying';
/** "We move slowly" is about the training, and "we move it" is not. */
const THING = '(?:it|that|this|them|you|everything|(?:your|the|today\'s|tomorrow\'s) (?:[a-z-]+ )?(?:workout|session|sets?|time|plan|log|call|numbers?|reminder))(?![a-z])';
const SMALL = '(?: (?:have|has|had|just|already|also|now|then|quickly|gladly|go ahead and))*';
const NAMED = '(?:your|the|today\'s|tomorrow\'s)? ?(?:workout|session|sets|plan|log|changes)';
const CLAIMS = [
  word(`i(?:'ve|'d)?${SMALL} (?:${DONE})`), word(`we(?:'ve)?${SMALL} (?:${DONE}) ${THING}`),
  word(`i(?:'ll| will|(?: am|'m) (?:going to|gonna|about to))${SMALL} (?:${DO})`), word(`we(?:'ll| will|(?: are|'re) (?:going to|gonna|about to))${SMALL} (?:${DO}) ${THING}`),
  word(`i(?: am|'m)${SMALL} (?:${DOING})`), word(`we(?: are|'re)${SMALL} (?:${DOING}) ${THING}`), new RegExp('(?<![a-z])(?<!(?:shall|should|can|could|may) )i call you(?![a-z])'),
  new RegExp(`^(?:(?:ok|okay|sure|great|now) )*(?:${DOING}) ${THING}(?! (?:is|was|can|would))`),
  new RegExp(`^(?:(?:ok|okay|sure|great|now|all|done) )*(?:${DONE.replace('|set|put', '')})(?:$| (?:${THING}|for|to|in|now|today))`),
  new RegExp(`(?:(?<![a-z])(?:is|are|was|were|been|got|will be)|'s|'re)(?: (?:now|all|already|safely|just|being|successfully))* (?:${DONE})(?![a-z])`),
  /(?:(?<![a-z])(?:is|are)|'s|'re)(?: [a-z]+){0,2} (?:in|on) (?:your|the|my) (?:log|diary|calendar|records?)(?![a-z])/,
  word('all set'), word('(?:it|that|this|everything)(?:\'s| is)(?: all)? done(?! well)'), word('consider (?:it|that)'),
  // Without a verb of its own, or with another one for the same.
  word(`${NAMED} (?:${DONE.replace('|set|put', '')})`), word('reminder set'), word(`(?:${NAMED}) (?:is|are) (?:now |all )*(?:in|off|tomorrow now)`), word('(?:today|tomorrow) is off'),
  word('i(?:\'ve| have)? (?:made|did) (?:the|that|a|your) (?:changes?|note|switch)|changes? (?:is|are|was|were) made'), word('i(?:\'ve| have)? (?:wrote|written) (?:it|that|this|them|your)'), word('i(?:\'ll| will) write'),
  word('taken care of|(?:took|take) care of (?:it|that|this|everything)|i(?:\'ve| have)? (?:dropped|cleared|pushed|taken|took) (?:it|that|the|your)|i have it (?:saved|noted)'),
  word('i(?:\'ll| will) (?:give you a|let you know|wake you|check (?:on|in))|(?:my|expect (?:a|my)) call(?: comes| is coming| at)?'), word('ma+ya (?:has )?(?:saved|moved|logged|changed)'),
  // [SPEAKER] The same in Hindi and Tamil.
  /(?<![a-z])(?:save|log|move|skip|note|cancel|kal) kar (?:di\w*|l\w*)|(?<![a-z])(?:call karu\w*|save pann\w*|maine)(?![a-z])|(?:सेव|कैंसल|बदल|नोट|कल|मूव) कर (?:दि|दू|ली|ल)|மித்துவிட்|(?:சேவ்|கால்|மாத்தி) ?(?:பண்ற|பண்ணி|ட்ட)/,
  word('you(?:\'ll| will) (?:get|receive|have|hear) (?:[a-z]+ ){0,2}(?:call|ring|reminder|from me)'),
];
const DENIED = /(?<![a-z])(?:not|never|nothing|cannot)(?![a-z])|n't(?![a-z])/;
const CONSOLE = /(?<![a-z])(?:do not|don't) (?:worry|forget)(?: about (?:it|that))?(?![a-z])/g;

function isClaim(lower: string, { today, last, next }: TalkFacts): boolean {
  const starts = [today.start, next?.start.split(' at ')[1]].flatMap((start) => (start ? [start.toLowerCase(), start.toLowerCase().replace(':00', '')] : []));
  return lower.replace(CONSOLE, ';').replace(/(?<![a-z])let's(?![a-z])/g, 'let us').replace(/(?<![a-z])set to (?:go|start)(?![a-z])/g, 'ready').split(/[.!?;,](?!\d)|(?<![a-z])(?:but|and|so|because)(?![a-z])/).map((part) => part.trim()).some((part) => CLAIMS.some((claim) => {
    const found = claim.exec(part);
    if (!found || DENIED.test(part.slice(0, found.index + found[0].length))) return false;
    // What the facts say themselves: the time that the workout has, and an old workout that was skipped.
    if (/(?:set|scheduled)$/.test(found[0]) && !part.includes('all set') && starts.some((start) => part.includes(`for ${start}`) || part.includes(`at ${start}`))) return false;
    return !(found[0].endsWith('was skipped') && last?.status === 'skipped' && part.includes(last.day.toLowerCase()));
  }));
}

// Numbers, days and times.

const DAY = 24 * 60;
const HALF = DAY / 2;
interface Clock { minutes: number; /** It was said without a part of the day. */ isOpen: boolean; /** "Half past six" and "6:30" can only be a time. */ isSure: boolean; /** "At 8" is one too. */ isAt: boolean }
const CLOCK = /(half past |quarter past |quarter to )?(\d{1,2}|[\p{L}\p{M}]+)(?:[:.](\d\d))?(?: o'clock)? ?(a\.?m(?![a-z])|p\.?m(?![a-z])|in the morning|in the afternoon|in the evening|at night|tonight)?/gu;

/** Every time of the day in a text. Without `isAll` only those with a part of the day. */
export function clocksIn(text: string, isAll: boolean): Clock[] {
  return [...text.toLowerCase().matchAll(CLOCK)].flatMap(({ 1: before, 2: hourSaid, 3: minuteSaid, 4: part, index }): Clock[] => {
    const hour = numbersOf(hourSaid!, isAll)[0]?.value;
    if (hour === undefined || !Number.isInteger(hour) || hour > 23 || (!part && !isAll)) return [];
    const extra = before?.startsWith('half') ? 30 : before === 'quarter past ' ? 15 : before ? -15 : Number(minuteSaid ?? 0);
    const isMorning = part !== undefined && /^a|morning/.test(part) && !part.startsWith('at');
    const minutes = part === undefined || hour > 12 ? hour * 60 : (hour % 12) * 60 + (isMorning ? 0 : HALF);
    return [{ minutes: (minutes + extra + DAY) % DAY, isOpen: part === undefined && hour <= 12, isSure: !!(part || before || minuteSaid), isAt: /(?<![a-z])(?:at|to|by) $/.test(text.toLowerCase().slice(0, index)) }];
  });
}

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
/** Small ones that are no fact: "five minutes", "two deep breaths", "1 easy move". */
const ORDINARY = /^[\p{L}\p{N}]+ (?:(?:easy|small|little|short|quick|slow|gentle|deep|simple|more|first) )*(minutes?|breaths?|steps?|moves?|moments?|things?)(?![a-z])/u;
const isOrdinary = (text: string, value: number, at: number): boolean => {
  const [, thing] = ORDINARY.exec(text.slice(at)) ?? [];
  if (!thing || /(?<![a-z])(?:in|after|for the last) $/.test(text.slice(0, at))) return false;
  return value <= (thing.startsWith('move') ? 1 : 5);
};

/** The numbers in a sentence, with "twenty five" as one. "One" alone is mostly no number, as in "that one". */
function numbersSaid(text: string): number[] {
  const numbers: number[] = [];
  let tens = false;
  for (const { value, isWord, at } of numbersOf(text)) {
    if (tens && isWord && value >= 1 && value < 10) numbers.push(numbers.pop()! + value);
    else if ((!isWord || value !== 1) && !isOrdinary(text.toLowerCase(), value, at)) numbers.push(value);
    tens = isWord && value >= 20 && value < 100 && value % 10 === 0;
  }
  return numbers;
}

/** The numbers in which a time can be said: "half past six", "18:30", "ten to seven". */
function partsOf({ minutes }: Clock): number[] {
  const [hour, minute] = [Math.floor(minutes / 60), minutes % 60];
  const short = (one: number) => one % 12 || 12;
  return [hour, short(hour), minute, ...(minute > 30 ? [short(hour + 1), 60 - minute] : [])];
}

function numbersKnown(facts: TalkFacts, told: readonly string[]): Set<number> {
  const { now, today, next } = facts;
  const known = new Set([0.5, today.moves.length, ...numbersOf(JSON.stringify(facts)).map(({ value }) => value), ...told.flatMap((one) => [...amountsIn(one)])]);
  known.add(today.moves.reduce((sum, { target }) => sum + Number(/^\d+/.exec(target)?.[0] ?? 0), 0));
  for (const clock of [now, today.start, next?.start].flatMap((one) => (one ? clocksIn(one, false) : []))) for (const part of partsOf(clock)) known.add(part);
  const [from, to] = [clocksIn(now, false)[0], today.start ? clocksIn(today.start, false)[0] : undefined];
  if (from && to && facts.about_day === 'today') {
    const left = Math.abs(to.minutes - from.minutes);
    for (const one of [left, Math.round(left / 5) * 5, Math.round(left / 10) * 10, Math.floor(left / 60), Math.round(left / 60), left % 60]) known.add(one);
  }
  return known;
}

/** A day or a time with its half of the day must be one that she was given. */
function fitsTimes(lower: string, facts: TalkFacts, told: readonly string[]): boolean {
  const given = `${JSON.stringify(facts)} ${told.join(' ; ')}`.toLowerCase();
  const today = WEEKDAYS.findIndex((day) => facts.now.toLowerCase().startsWith(day));
  const near = today < 0 ? [] : [today + 6, today, today + 1].map((day) => WEEKDAYS[day % 7]);
  if (WEEKDAYS.some((day) => lower.includes(day) && !given.includes(day) && !near.includes(day))) return false;
  const known = [...[facts.now, facts.today.start ?? '', facts.next?.start ?? ''].flatMap((one) => clocksIn(one, false)), ...told.flatMap((one) => clocksIn(one, true))];
  return clocksIn(lower, true).filter(({ isSure }) => isSure)
    .every(({ minutes, isOpen }) => known.some((one) => one.minutes === minutes || ((isOpen || one.isOpen) && one.minutes % HALF === minutes % HALF)));
}

const MOST_LETTERS = 300;

/** The sentence of the model on one line, or null when she must not say it. */
export function checkSay(say: string, facts: TalkFacts, { words, history }: Pick<Said, 'words' | 'history'>): string | null {
  const text = say.normalize('NFC').replace(/[\u2018\u2019]/g, '\'').replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();
  const lower = text.toLowerCase();
  if (text.length === 0 || text.length > MOST_LETTERS) return null;
  if (NO_COUNT.test(lower) || !/\p{L}/u.test(text)) return null;
  if (painWords(text) || HEALTH.some((one) => one.test(lower)) || INSIDE.test(lower) || isClaim(lower, facts)) return null;
  if (!suitsEater(text, facts.food, [words, ...history.filter(({ who }) => who === 'you').map((one) => one.text)].join(' ; '))) return null;
  const told = [words, ...history.filter(({ who }) => who === 'you').map((one) => one.text)];
  const known = numbersKnown(facts, told);
  return numbersSaid(text).every((value) => known.has(value)) && fitsTimes(lower, facts, told) ? text : null;
}
