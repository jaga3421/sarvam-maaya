import type { BodyArea } from './types';

// When unsure, ask: a needless question is better than a missed report. So words match with any ending and in
// joined spellings, and unrelated words are left out by name. A speaker must check the Tamil and Hindi parts.

/** Latin letters: `(?<![a-z])` is the start of a word and `[a-z]*` any ending. */
const PAIN = [
  /(?<![a-z])pain(?!t)[a-z]*/,                     // not paint, painting
  /(?<![a-z])(?:hurt|injur)[a-z]*/,
  /vali(?:k|ch)[a-z]*/,                            // valikkudhu, valichudhu
  /(?<!deepa|dipa)vali(?:ya+)?(?![a-z])/,          // nenjuvali, not the festival Deepavali
  /(?<!stan)dard(?![a-z])/,                        // kamardard, not standard
  /வலி(?!மை|யுறுத்)/,                               // நெஞ்சுவலி; not வலிமை (strength) or வலியுறுத்து (insist)
  /दर्द/,
];

/** Urgent together with any pain word. */
const CHEST = [
  /(?<![a-z])(?:chest|heart|nenj|seene|seena|chh?aa?th?i)[a-z]*/,
  /நெஞ்ச/, /மார்ப/, /सीन[ेा]/, /छाती/,
];

/** Urgent alone. */
const URGENT = [
  /(?<![a-z])(?:faint|dizz|breathless|mayakk?am|chakk?ar)[a-z]*/,
  /(?<![a-z])(?:can ?not|can'?t|could ?not|couldn'?t|unable to|not able to|trouble|difficulty|hard to|struggl[a-z]*)(?![a-z]).{0,25}breath/,
  /(?<![a-z])(?:short|shortness|out) of breath/,
  /மயக்க/, /மூச்ச/, /चक्कर/,
];

const AREAS: [BodyArea, RegExp][] = [
  ['neck', /(?<![a-z])neck/], ['shoulder', /(?<![a-z])shoulder/], ['elbow', /(?<![a-z])elbow/], ['wrist', /(?<![a-z])wrist/],
  ['hip', /(?<![a-z])hips?(?![a-z])/], ['knee', /(?<![a-z])knee/], ['ankle', /(?<![a-z])ankle/],
  ['back', /(?<![a-z])back(?![a-z])/],             // last, because "back" is also an ordinary word
];

/** A guess to fill in the pain question, or null. A hit never acts by itself. */
export function painWords(text: string): { area: BodyArea | null; urgent: boolean } | null {
  const plain = text.normalize('NFC').toLowerCase().replace(/[\u2018\u2019`]/g, '\'').replace(/\s+/g, ' ');
  const has = (patterns: RegExp[]) => patterns.some((pattern) => pattern.test(plain));
  const hurts = has(PAIN);
  const urgent = has(URGENT) || (hurts && has(CHEST));
  if (!urgent && !hurts) return null;
  return { area: AREAS.find(([, pattern]) => pattern.test(plain))?.[0] ?? null, urgent };
}
