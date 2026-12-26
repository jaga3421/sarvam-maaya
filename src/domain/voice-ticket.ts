import type { FirstCallFacts, SecondCallFacts } from './facts';
import { LANGUAGE_NAMES } from './library/names';
import type { LanguageCode } from './types';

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

/** The agent may speak only these. Every other language starts in English until it has been tested. */
const GREETINGS: Partial<Record<LanguageCode, (name: string) => string>> = {
  en: (name) => `Hi ${name}, this is Maaya, your AI workout coach. Is this a good time?`,
  ta: (name) => `Hi ${name}, நான் Maaya, உங்க AI workout coach. இப்போ பேசலாமா?`,
  hi: (name) => `Hi ${name}, मैं Maaya, आपकी AI workout coach. अभी बात कर सकते हैं?`,
};

/** After a workout that was done. Hindi keeps its other greeting until a speaker has written one. */
const AFTER: typeof GREETINGS = {
  en: (name) => `Hi ${name}, this is Maaya. How are you after the workout?`,
  ta: (name) => `Hi ${name}, நான் Maaya. Workout முடிஞ்சு எப்படி இருக்கீங்க?`,
};

/** The short call asks at once. Only in English, because no speaker has written another one. */
const shortGreeting = (name: string, day: string): string =>
  `Hi ${name}, this is Maaya. How was your day, and which sets and reps did you do${day === 'none' ? '' : ` on ${day}`}?`;

export function voiceWords(facts: FirstCallFacts | SecondCallFacts, code: LanguageCode) {
  const name = nameForVoice(facts.user_name);
  const language = GREETINGS[code] ? code : 'en';
  const isDone = 'workout_status' in facts && facts.workout_status === 'done';
  const isShort = 'call_style' in facts && facts.call_style === 'short';
  const greet = (isDone && AFTER[language]) || GREETINGS[language]!;
  return { languageName: LANGUAGE_NAMES[language], greeting: isShort ? shortGreeting(name, facts.day_name) : greet(name), variables: { ...facts, user_name: name } };
}
