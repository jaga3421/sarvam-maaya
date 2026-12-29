import { EXERCISES } from './library/exercises';
import { howTo } from './library/how-to';
import { moveName } from './library/names';
import { hasOwn, OWN, ownMove } from './library/own-language';
import { movesIn } from './talk-heard';
import type { LanguageCode, PlannedMove, Profile } from './types';
import { kindOfToday } from './voice-note';

// How to do a move comes from our own list, word for word, as in the workout. The model once mixed the tips of two moves.

/** [SPEAKER] "How do I do a goblet squat?", in English, Hindi and Tamil. */
const ASKS_HOW = new RegExp([
  '(?<![a-z])how (?:do|to|does|should|can|is|are|must|exactly)(?![a-z])(?! (?:many|much|long|often))', '(?<![a-z])(?:what (?:is|are|\'s)|what\'s|explain|show me|teach me|describe) (?:a |an |the |me |how )?',
  '(?<![a-z])(?:kaise|kese|eppadi|epdi|epadi)(?![a-z])', 'कैसे', 'எப்படி', 'எப்டி',
].join('|'));
/** The same words can ask for something else: "How did I do with the squats?", "What is my squat target?", "How many ...". */
const ASKS_ELSE = /(?<![a-z])(?:how (?:many|much|long|often)|did|my|target|plan|sets?|reps?|weight|kilos?|kg|tomorrow|instead|better|next|last|kitn[aei]|evvalavu|ethana)(?![a-z])|कितन|எத்தன|எவ்வளவு/;

/** The steps and the tip of the move that somebody asks about. Null when they ask for something else. */
export function tellHow(words: string, items: readonly PlannedMove[], profile: Profile, code: LanguageCode): { say: string; isOwn: boolean } | null {
  const text = words.normalize('NFC').toLowerCase().replace(/[\u2018\u2019]/g, '\'');
  if (!ASKS_HOW.test(text) || ASKS_ELSE.test(text)) return null;
  const today = items.map(({ exerciseId }) => exerciseId);
  const [named] = movesIn(words, today);
  if (!named) return null;
  const exerciseId = kindOfToday(named.exerciseId, today) ?? named.exerciseId;
  const move = EXERCISES.find(({ id }) => id === exerciseId)!;
  // A move that something hurting has taken out is not explained, so that nobody tries it.
  if (profile.injuries.some(({ cleared, area, exerciseId: hurt }) => !cleared && (hurt === exerciseId || move.loads.includes(area)))) return { say: 'That move is out of your plan for now, so leave it for today.', isOwn: false };
  const variant = items.find((item) => item.exerciseId === exerciseId)?.variant;
  const english = howTo({ exerciseId, variant }, profile.equipment)!;
  const own = hasOwn(code) ? ownMove(english, OWN[code]) : null;
  const { steps, cue } = own ?? english;
  return { say: `${moveName(exerciseId, variant)}: ${[...steps, cue].join(' ')}`, isOwn: own !== null };
}
