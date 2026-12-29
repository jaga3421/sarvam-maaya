import type { LanguageCode } from '@/domain/types';

// What the scripted coach says. Each function gives one or more whole sentences.
// Tamil is not here: a speaker has to check those lines first. Until then everyone hears English.

/** The languages in which a speaker has checked the lines. */
export const CHECKED_LANGUAGES: readonly LanguageCode[] = ['en'];

export const LINES = {
  hello: (name: string) => `Hi ${name}, this is Maaya, your AI gym buddy.`,
  last: {
    done: 'Last time you finished your workout. Nice.',
    left_out: 'Last time you finished your workout. You left out a move, and that was the right thing to do.',
    skipped: 'The last workout did not happen. That is fine, we start again.',
    'stopped early': 'Last time you stopped early, and that was the right thing to do.',
    none: 'This is our first workout together.',
  },
  workOn: (cue: string) => `One thing to work on: ${cue}.`,
  plan: (start: string) => `Your workout is ${start}. Does that still work?`,
  ok: (food = '', stretch = '') => joined('Done, it is saved.', food, stretch, 'See you then!'),
  skip: 'Okay, no workout today. See you at the next one.',

  wellDone: (name: string) => `Well done, ${name}. Workout finished.`,
  leftOut: 'You left out the move that hurt, and that was the right thing to do.',
  nextTime: (point: string, cue: string) => `${point}. Next time: ${cue}.`,
  improving: (topic: string) => `Your ${topic} is improving. Keep going.`,
  fixed: (topic: string) => `Your ${topic} looks good now.`,
  felt: 'How did it feel?',
  next: (start: string, stretch = '', food = '') => joined(start ? `Next one is ${start}.` : LINES.noNext, stretch, food),
  // Said to someone who may feel guilty already, so it lets them off before it asks.
  notLogged: (name: string) => `Hi ${name}. There is no workout saved for today, and that is okay. What happened?`,
  skipped: (name: string) => `Hi ${name}. No workout today, and that is okay. What happened?`,
  stopped: (name: string) => `Hi ${name}. You stopped early, and that was the right thing to do. How do you feel now?`,
  howAreYou: (name: string) => `Hi ${name}. How do you feel now?`,
  takeItEasy: 'Take it easy today.',
  offer: 'No problem. Shall we do it tomorrow?',
  nextIs: (start: string) => `Your next workout is ${start}.`,
  noNext: 'No other workout is planned yet.',
  bye: 'Okay. Talk to you soon!',
} as const;

function joined(...sentences: string[]): string {
  return sentences.filter(Boolean).join(' ');
}
