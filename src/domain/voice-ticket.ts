import { STOPPED, type FirstCallFacts, type SecondCallFacts } from './facts';
import { LANGUAGE_NAMES } from './library/names';
import { epochDay, localDate } from './time';
import type { Call, Instant, LanguageCode, UserDoc } from './types';

const MAX_NAME = 30;
const MAX_WORDS = 3;

/**
 * A name as the voice agent may see it. A person typed it, and it lands in the agent's instructions, so only letters
 * and what belongs in a name stay: no braces, no full sentence, no second line.
 */
export function nameForVoice(typed: string): string {
  const plain = typed.normalize('NFC').replace(/[^\p{L}\p{M}\p{Join_Control}'’\- ]+/gu, ' ').trim();
  const name = plain.split(/ +/).slice(0, MAX_WORDS).join(' ').slice(0, MAX_NAME).trim();
  return /\p{L}/u.test(name) ? name : 'there';
}

/**
 * The agent may speak only these and English. Every other language starts in English until it has been tested. Each
 * greeting in this file says once that Maaya is an AI.
 */
const GREETINGS: Partial<Record<LanguageCode, (name: string) => string>> = {
  ta: (name) => `Hi ${name}, நான் Maaya, உங்க AI gym buddy. இப்போ பேசலாமா?`,
  hi: (name) => `Hi ${name}, मैं Maaya, आपकी AI gym buddy. अभी बात कर सकते हैं?`,
};

/** After a workout that was done: asks how they are, because the agent is told that the greeting has asked. */
const AFTER: typeof GREETINGS = {
  ta: (name) => `Hi ${name}, நான் Maaya, உங்க AI gym buddy. Workout முடிஞ்சு எப்படி இருக்கீங்க?`,
  hi: (name) => `Hi ${name}, मैं Maaya, आपकी AI gym buddy. Workout के बाद कैसा लग रहा है?`,
};

type Greet = (name: string) => string;
/** Several for each moment, so that two calls in a row do not begin alike. Only in English, for the same reason as below. */
const IN_ENGLISH: Record<'before' | 'done' | 'missed' | 'untold' | 'stopped', [Greet, ...Greet[]]> = {
  before: [
    (name) => `Hi ${name}, this is Maaya, your AI gym buddy. Got a minute?`,
    (name) => `Hi ${name}, Maaya here, your AI gym buddy. How are you doing today?`,
    (name) => `Hello ${name}, it is Maaya, your AI gym buddy. How is your day going?`,
  ],
  done: [
    (name) => `Hi ${name}, this is Maaya, your AI gym buddy. How are you after the workout?`,
    (name) => `Hi ${name}, Maaya here, your AI gym buddy. How did it go today?`,
    (name) => `Hello ${name}, it is Maaya, your AI gym buddy. How are you feeling now?`,
  ],
  missed: [
    (name) => `Hi ${name}, this is Maaya, your AI gym buddy. How was your day?`,
    (name) => `Hello ${name}, Maaya here, your AI gym buddy. How are things today?`,
  ],
  untold: [
    (name) => `Hi ${name}, this is Maaya, your AI gym buddy. How was your day, and did you get your workout in?`,
    (name) => `Hello ${name}, Maaya here, your AI gym buddy. How are you, and did you get to train today?`,
  ],
  stopped: [(name) => `Hi ${name}, this is Maaya, your AI gym buddy. Is it okay to talk for a minute?`],
};

/** Which greeting it is the turn of: another one than in the last call of the day, and than on the day before. */
export function greetingTurn(doc: UserDoc, now: Instant, call: Pick<Call, 'id' | 'kind'>): number {
  const tz = doc.profile?.timeZone ?? 'UTC';
  const today = localDate(now, tz);
  const before = doc.calls.filter(({ id, kind, answeredAt }) => id !== call.id && kind === call.kind && answeredAt && localDate(answeredAt, tz) === today);
  return epochDay(today) + before.length;
}

/** The short call asks at once. Only in English, because no speaker has written another one. */
const shortGreeting = (name: string, day: string): string =>
  `Hi ${name}, this is Maaya, your AI gym buddy. How was your day, and which sets and reps did you do${day === 'none' ? '' : ` on ${day}`}?`;

/** For a talk that the person has begun, so nobody asks whether it is a good time. */
const ANY_TIME = {
  en: (name: string) => `Hi ${name}, this is Maaya, your AI gym buddy. What is on your mind?`,
  ta: (name: string) => `Hi ${name}, நான் Maaya, உங்க AI gym buddy. என்ன பேசலாம்?`,
  hi: (name: string) => `Hi ${name}, मैं Maaya, आपकी AI gym buddy. क्या बात करनी है?`,
};

export function anyTimeWords(facts: FirstCallFacts, code: LanguageCode) {
  const words = voiceWords(facts, code);
  return { ...words, greeting: ANY_TIME[code === 'ta' || code === 'hi' ? code : 'en'](words.variables.user_name) };
}

export function voiceWords(facts: FirstCallFacts | SecondCallFacts, code: LanguageCode, turn = 0) {
  const name = nameForVoice(facts.user_name);
  const language = GREETINGS[code] ? code : 'en';
  const status = 'workout_status' in facts ? facts.workout_status : null;
  const after = 'call_style' in facts ? facts : null;
  const english = IN_ENGLISH[status === null ? 'before' : status === 'done' ? 'done' : status === STOPPED || status === 'none' ? 'stopped' : after?.call_style === 'save' ? 'untold' : 'missed'];
  const greet = (status === 'done' && AFTER[language]) || GREETINGS[language] || english[turn % english.length]!;
  return { languageName: LANGUAGE_NAMES[language], greeting: after?.call_style === 'short' ? shortGreeting(name, after.day_name) : greet(name), variables: { ...facts, user_name: name } };
}
