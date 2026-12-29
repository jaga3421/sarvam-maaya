import { inLatin } from './own-letters';

// What training feels like, and nothing else: "my legs are burning", "arms are sore from yesterday". The model that senses
// pain takes that for a complaint. Every word has to be known here. A joint, the neck, the back, the chest, one side
// alone or any other word makes it false, and then the model is asked.

/** Only as more than one: "my leg is burning" can be a complaint. */
const MUSCLES = ['legs', 'arms', 'thighs', 'calves', 'quads', 'glutes', 'hamstrings', 'abs', 'biceps', 'triceps', 'muscles', 'pairon', 'जांघें', 'जाँघें', 'मसल्स', 'पैर', 'கால்', 'தொடை', 'மசில்ஸ்'];
const EFFORT = ['burn', 'burning', 'burns', 'sore', 'tired', 'heavy', 'exhausted', 'stiff', 'fire', 'thak', 'थक', 'जल', 'भारी', 'थके', 'எரியுது', 'டயர்டா', 'டயர்ட்', 'சோர்வா', 'களைப்பா'];
/** [SPEAKER] They say who, when and how much, and never where or what happened. */
const SMALL = ['i', 'am', 'im', 'is', 'are', 'was', 'were', 'my', 'the', 'both', 'all', 'feel', 'feels', 'feeling', 'so', 'very', 'really', 'a', 'bit', 'little', 'quite', 'too', 'just', 'and', 'but', 'good', 'nice', 'great',
  'from', 'after', 'since', 'yesterday', 'today', 'now', 'already', 'this', 'that', 'workout', 'squats', 'lunges', 'push', 'ups', 'okay', 'ok', 'fine', 'it', 'maya', 'can', 'on', 'to', 'be', 'normal', 'first', 'day',
  'मेरे', 'रहे', 'रहा', 'रही', 'हैं', 'है', 'हूँ', 'हूं', 'गया', 'गए', 'गई', 'गये', 'बहुत', 'आज', 'थोड़े', 'थोड़ा', 'मैं', 'कल', 'के', 'से', 'पर', 'अच्छा', 'बर्न', 'में', 'gaya', 'gaye', 'gayi', 'raha', 'rahe', 'hai', 'hain', 'bahut', 'aaj',
  'என்', 'எனக்கு', 'ரொம்ப', 'இருக்கு', 'இருக்கேன்', 'கொஞ்சம்', 'இன்னைக்கு', 'ஆனா', 'சூப்பர்', 'நல்லா', 'romba', 'konjam', 'iruku', 'irukku', 'aana', 'super'];
const setOf = (words: string[]) => new Set(words.map((word) => word.normalize('NFC')));
const [EFFORTS, KNOWN] = [setOf(EFFORT), setOf([...MUSCLES, ...EFFORT, ...SMALL])];

export function isPlainEffort(text: string): boolean {
  const words = inLatin(text).normalize('NFC').toLowerCase().replace(/['\u2018\u2019]/g, '').match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  return words.some((word) => EFFORTS.has(word)) && words.every((word) => KNOWN.has(word));
}
