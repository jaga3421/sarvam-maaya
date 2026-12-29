import type { TalkFacts } from './talk-turn';

// Short questions about a day whose answer is in the facts. The model often did not understand them in Hindi and Tamil, and
// it once said that a day with a workout that was stopped early does not count.

const plain = (words: string): string => words.normalize('NFC').toLowerCase().replace(/[\u2018\u2019]/g, '\'').replace(/[?!.,।]+/g, ' ').replace(/\s+/g, ' ').trim();
/** [SPEAKER] What, when and which. */
const WHAT = /(?<![a-z])(?:what|what's|when|kya|kab|kaun|enna|eppo|eppa)(?![a-z])|क्या|कब|कौन|என்ன|எப்போ|எப்ப/;
const TODAY = /(?<![a-z])(?:aaj|innaikku|innaiku|inniku|indru|today)(?![a-z])|आज|இன்னை|இன்னிக்கு|இன்று/;
const TOMORROW = /(?<![a-z])(?:kal|naalaikku|naalaiku|naalai|tomorrow)(?![a-z])|(?<!\p{L})कल(?![\p{L}\p{M}])|நாளை/u;
/** [SPEAKER] Then they want or tell something, or it is not about the plan. "Kal" and "कल" are also yesterday. */
const ELSE = new RegExp(['(?<![a-z])(?:move|shift|change|badal[a-z]*|skip|call|log|save|time|sakt[a-z]*|maath[a-z]*|kiya|kiye|hua|tha|thi|the|pannen|kha[a-z]*|saapid[a-z]*|eat|food|weather|mausam|did|done)(?![a-z])',
  'बदल|शिफ्ट|स्किप|कॉल|टाइम|किया|किए|हुआ|था|सकत|खा|मौसम', 'மாத்|மாற்|ஸ்கிப்|கால்|டைம்|பண்ணேன்|பண்ணினேன்|செய்தேன்|முடியுமா|சாப்பி|வானிலை'].join('|'));
const MOST_WORDS = 9;

/** "Did I finish my workout today?", "How did I do?", "Does it count?" */
const FINISHED = /^(?:(?:so|and|hey|maaya|ok|okay) )*(?:how did i do|how was (?:my|the|today's) workout|did i (?:finish|complete|do)(?: all of)? (?:my |the |today's )?workout|did (?:my |the |today's )?workout count|does (?:it|today|that|my workout|the workout|this|this workout)(?: still)? count|what did i do)(?: today)?$/;

/** [SPEAKER] The same in Hindi and Tamil: "Aaj ka workout count hua kya?", "இன்னைக்கு முடிச்சேனா?" */
const OWN_FINISHED = /(?<![a-z])(?:kya|क्या)(?![a-z]).*(?:count|poora|pura|khatam|पूरा|गिना|ख़?त्म)|(?:count|poora|pura|khatam|पूरा|गिना|ख़?त्म).*(?:kya|क्या)|count ?(?:aaguma|aacha|ஆகுமா|ஆச்சா|ஆயிடுச்சா)|முடிச்சேனா|முடிச்சிட்டேனா|கணக்குல வருமா/;

const andNext = (first: string, { next }: TalkFacts): string => (next ? `${first} Your next workout is ${next.start}: ${next.moves}.` : first);
const planned = ({ today }: TalkFacts): string => today.moves.map(({ name, target }) => `${name} ${target}`).join(', ');

/** The answer to such a question, or null. `isEnglish`: she answers in English, where the model does the questions about the plan well. */
export function tellDay(words: string, facts: TalkFacts, isEnglish: boolean): string | null {
  const text = plain(words);
  const { today, next } = facts;
  if (facts.about_day !== 'today') return null;
  // Without sets in the facts, pain ended it. Nobody hears then that it was too little.
  const done = !today.counts ? null : today.sets ? `You did ${today.sets}. That counts.` : 'You stopped early today, and that was the right thing to do. What you did counts.';
  if (FINISHED.test(text) || (OWN_FINISHED.test(text) && text.split(' ').length <= MOST_WORDS)) return done;
  if (isEnglish || !WHAT.test(text) || ELSE.test(text) || text.split(' ').length > MOST_WORDS) return null;
  if (TOMORROW.test(text)) return next?.start.startsWith('tomorrow') ? `Your next workout is ${next.start}: ${next.moves}.` : andNext('There is no workout tomorrow.', facts);
  if (!TODAY.test(text)) return null;
  if (done) return today.sets ? andNext(done, facts) : done;
  if (today.status === 'planned' && today.start && today.moves.length > 0) return `Your workout is today at ${today.start}: ${planned(facts)}.`;
  if (today.status === 'in_progress' && today.moves.length > 0) return `Your workout is on now: ${planned(facts)}.`;
  return today.status === 'rest' || today.status === 'skipped' ? andNext('There is no workout today.', facts) : null;
}
