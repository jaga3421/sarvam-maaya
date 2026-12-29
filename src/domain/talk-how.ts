import { EXERCISES } from './library/exercises';
import { howTo } from './library/how-to';
import { moveName } from './library/names';
import { hasOwn, OWN, ownMove } from './library/own-language';
import { movesInEnglish } from './library/own-letters';
import { movesIn } from './talk-heard';
import type { LanguageCode, PlannedMove, Profile } from './types';
import { kindOfToday } from './voice-note';

// How to do a move comes from our own list, word for word, as in the workout. A model never explains one: it once mixed the
// tips of two moves, and once made the steps up.

export const WHICH_MOVE = 'I am not sure which move you mean. Tap a move on home to see its steps.';

/** [SPEAKER] "How do I do a goblet squat?", in English, Hindi and Tamil. */
const ASKS_HOW = new RegExp([
  '(?<![a-z])how (?:do|to|does|should|can|is|are|must|exactly)(?![a-z])(?! (?:many|much|long|often))', '(?<![a-z])(?:what (?:is|are|\'s)|what\'s|explain|show me|teach me|describe|steps (?:of|for)|step by step|tell me about) (?:a |an |the |me |how )?',
  '(?<![a-z])(?:kaise|kese|eppadi|epdi|epadi|sikha\\w*|samjha\\w*)(?![a-z])', 'कैसे', 'सिखा', 'स्टेप', 'ஸ்டெப்', 'समझा', 'எப்படி', 'எப்டி', 'எப்பிடி', 'கத்துக்', 'சொல்லிக்? ?கொடு', 'சொல்லித் ?தா',
].join('|'));
/** The same words can ask for something else: "How did I do with the squats?", "What is my squat target?", "How many ...". */
const ASKS_ELSE = /(?<![a-z])(?:how (?:many|much|long|often)|did|my|target|plan|sets?|reps?|weight|kilos?|kg|tomorrow|instead|better|next|last|kitn[aei]|evvalavu|ethana)(?![a-z])|कितन|எத்தன|எவ்வளவு/;
/** [SPEAKER] That it is about doing a move: "how do I do a burpee", "burpee kaise karte hain", "பர்பி எப்படி பண்றது". */
const ASKS_DOING = /(?<![a-z])(?:how (?:do|to|should|can|does)(?: (?:i|you|we|one|someone))?(?: (?:do|perform)(?! (?:it all|this app))| (?=[a-z-]+(?: [a-z-]+)?$))|(?:explain|show me|teach me|describe) (?:how to do|the steps)|steps (?:of|for)|step by step(?![a-z])|(?:kaise|kese) k[ai]\w*|(?:eppadi|epdi|epadi) (?:pan|sei|sey)\w*)|(?:कैसे|कैसे-कैसे) (?:कर|कि)|करना सिखा|स्टेप|ஸ்டெப்|(?:எப்படி|எப்டி|எப்பிடி) (?:பண்|செய்|செஞ்)/;
/** [SPEAKER] Then it is about the app or the day, and no move. */
const NO_MOVE = /(?<![a-z])(?:log|save|call|change|move (?:it|the workout)|shift|skip|start|begin|stop|workout|app|time|streak|day|today|tomorrow|help|use|talk|feel|feeling|sleep|eat|motivat\w*|set it)(?![a-z])|लॉग|सेव|कॉल|बदल|टाइम|वर्कआउट|वर्कऑउट|ऐप|शुरू|स्किप|आज|मदद|லாக்|சேவ்|கால்|மாத்|டைம்|ஒர்க்அவுட்|வொர்க்அவுட்|ஆரம்பி|ஸ்கிப்|ஆப்|இன்னை/;

/** [SPEAKER] Another kind of one of ours: its steps are not ours. */
const OTHER_KIND = /(?<![a-z])(?:jump(?:ing)?|sumo|pistol|bulgarian|split|hammer|diamond|pike|walking|side (?:plank|lunge)|(?:in|de)cline|extensions?)(?![a-z])|जंप|जम्प|सूमो|पिस्टल|बुल्गेरियन|डायमंड|हैमर|साइड (?:प्ल|लंज)|ஜம்ப்|சுமோ|பிஸ்டல்|டைமண்ட்|ஹேமர்|சைடு? (?:பிள|ப்ள|லஞ்)/;

const plain = (words: string): string => words.normalize('NFC').toLowerCase().replace(/[\u2018\u2019]/g, '\'').replace(/[?!.,।]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Whether somebody wants to know how a move goes. */
export const asksHow = (words: string): boolean => ASKS_HOW.test(plain(words)) && !ASKS_ELSE.test(plain(words));

/** [SPEAKER] What steps are made of: parts of the body, and what to do with them. */
const STEPS = /(?<![a-z])(?:knees?|hands?|feet|foot|hips?|chest|back|arms?|elbows?|shoulders?|heels?|core|floor|legs?|toes|bend|lower|lift|straight|squeeze|exhale|inhale|breathe)(?![a-z])|घुटन|हाथ|पैर|पंज|कमर|पीठ|छाती|सीन|कंध|कोहनी|ज़मीन|जमीन|फर्श|सीध|झुक|मोड़|उठा|नीचे|सांस|साँस|முழங்கால|முட்டி|(?:கைய|கைக|கை )|கால்|பாத|இடுப்ப|முதுக|மார்ப|தோள்|தரை|நேரா|மடக்|மடிச்|வளை|தூக்|கீழ|மூச்ச/g;
/** Whether an answer of the model explains a move. One part alone can be a kind word. */
export const givesSteps = (say: string): boolean => new Set(say.normalize('NFC').toLowerCase().match(STEPS)).size >= 2;

/**
 * The steps and the tip of the move that somebody asks about, or that we do not know which one they mean. Null when they
 * ask for something else.
 */
export function tellHow(words: string, items: readonly PlannedMove[], profile: Profile, code: LanguageCode): { say: string; isOwn: boolean } | null {
  if (!asksHow(words)) return null;
  const today = items.map(({ exerciseId }) => exerciseId);
  // The search takes one "s" away, and not the "es" of "crunches".
  const [named] = movesIn(movesInEnglish(plain(words)).replace(/(ch|ss)es(?![a-z])/g, '$1'), today);
  if (named && OTHER_KIND.test(plain(words))) return { say: WHICH_MOVE, isOwn: false };
  if (!named) return ASKS_DOING.test(plain(words)) && !NO_MOVE.test(plain(words)) ? { say: WHICH_MOVE, isOwn: false } : null;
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
