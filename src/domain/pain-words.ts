import type { BodyArea } from './types';

// When unsure, ask: a needless question is better than a missed report. So words match with any ending and in
// joined spellings, and unrelated words are left out by name. A speaker must check the Tamil and Hindi parts.

/** Latin letters: `(?<![a-z])` is the start of a word. Without it the word may be joined to one before it. */
const PAIN = [
  /(?<!(?<![a-z])s|cam)pain(?!t)/,                 // kneepain; not paint, painting, Spain or campaign
  /(?<!yog)hurt|injur/,                            // not yoghurt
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
  /(?<![a-z])(?:faint|dizz|breathless|mayakk?am|chakk?ar|light ?head)[a-z]*/,
  /(?<![a-z])(?:can ?not|can'?t|could ?not|couldn'?t|unable to|not able to|trouble|difficulty|hard time|struggl[a-z]*)(?![a-z]).{0,25}breath/,
  // Not over a comma: "hard to do, breathed well" is fine.
  /(?<![a-z])hard to [^,.;!?]{0,25}breath/,
  /(?<![a-z])(?:short|shortness|out) of breath/,
  // "Squeeze your chest" is a cue, so these need "in" or a word like it.
  /(?<![a-z])(?:squeez(?:e|ing)|burn(?:ing)?) (?:(?:feeling|sensation) )?(?:in|inside|across|around|over) (?:(?:of|my|the|whole|entire|middle|cent(?:er|re)|left|right|upper|lower|front|side|part) ){0,6}chest(?! ?press(?!ure))/,
  // Tightness, pressure or heaviness in the chest. Only small words and words for a place may stand between, so
  // "chest up, core tight" stays quiet. "Heavy" needs a verb or a feeling: "went heavy on chest" is about weights.
  /(?<![a-z])chest ?(?:(?:is|was|feels?|felt|feeling|gets?|got|getting|has|had|a|bit|little|some|very|so|really|too) ){0,4}(?:tight|pressure)/,
  /(?<![a-z])chest (?:(?:is|was|feels?|felt|feeling|gets?|got|getting) )(?:(?:a|bit|little|very|so|really|too|feeling|getting) ){0,3}heav/,
  /(?<![a-z])(?:(?:tight(?:ness|ening)?|pressure|heaviness)|heavy(?= feeling| sensation)) (?:(?:feeling|sensation|in|on|across|around|over|inside|of|my|the|whole|entire|middle|cent(?:er|re)|(?:left|right|upper|lower|front)|side|part) ){0,8}chest(?! ?press(?!ure))/,
  /(?<![a-z])breath(?:ing|e)? (?:(?:is|was|feels?|felt|gets?|got|became|getting) )(?:(?:very|so|really|a|bit|too) ){0,3}(?:hard|heavy|tough)/,
  /(?<![a-z])breath(?:ing|e)? ?(?:(?:is|was|feels?|felt|gets?|got|became|very|so|really|a|bit) ){0,3}(?:trouble|difficult|problem|issue)/,
  /(?<![a-z])(?:pass|black)(?:ed|es|ing)?[ -]?out(?![a-z])/,
  /स(?:ाँ|ां)स.{0,25}(?:नही|तकलीफ|दिक्कत|परेशानी|मुश्किल|फूल)/, /(?<![a-z])saa?ns.{0,25}(?:nahi|takleef|dikkat|ph(?:oo?|u)l|fool)/,
  /மயக்க/, /மூச்ச/, /चक्कर/,
  // Dizzy or nearly fainting, in other words. "Thalai suthi" and "sar ghumao" are neck circles, so the endings matter.
  /(?<![a-z])(?:gidd(?:y|iness)|wooz(?:y|iness)|vertigo|unconscious|behosh|mayang)[a-z]*/,
  /(?<![a-z])(?:head|room|everything) (?:(?:is|was|started|starts|kept|keeps|felt) ){0,2}(?:spinning|spins|spun)(?![a-z])/,
  /(?<![a-z])(?:vision|eyes|everything) (?:(?:is|was|went|goes|got|gets|turned|going|getting|all) ){1,2}(?:black|dark)(?![a-z])/,
  /(?<![a-z])kann(?:a|ai|aiya|u)?(?: [a-z]+){0,2} ?katt?(?:udh?u|uth?u|uchu|ichu|ura|ara)/,
  /(?<![a-z])kann?(?:a|ai|u)?(?: [a-z]+){0,2} ?irutt?(?!h)[a-z]*/,
  /(?<![a-z])thal(?:a|ai)(?: [a-z]+){0,2} ?su(?:(?:th){1,2}|tt?h?r)(?:udh?u|uth?u|uchu|al|ura|ara)/,
  /(?<![a-z])kiru ?kiru/,
  /கண்ண?[ைு]?(?:க்)? ?கட்டு/, /கண்ண?[ைு]? ?இருட்ட/, /தலை(?:ச்)? ?(?:சுத்து[தறச]|சுற்று[தகவ]|சு(?:ற்ற|த்த)ல்)/, /கிறு ?கிறு/, /மயங்க/,
  /(?<![a-z])s[ai]r (?:[a-z]+ ){0,2}?gh(?:oo|u)m(?!a)/, /(?<![a-z])a?ankh?on (?:ke|k) (?:saa?mne|aa?ge) andh/,
  /(?<!\p{L})(?:सिर|सर) (?:\p{L}[\p{L}\p{M}]* ){0,2}?घूम/u, /आ(?:ँ|ं)खों के (?:सामने|आगे) अ(?:ँ|ं)धेर/, /बेहोश/,
];

/** Cues for good form, not reports. "My chest" or "chest tightness" would be a report, so they are not here. */
const FORM_CUES = /(?<![a-z])(?:(?:keep|keeping|hold|holding) (?:your |the )?|press with (?:your |the )?)chest tight(?![a-z])/g;

const AREAS: [BodyArea, RegExp][] = [
  ['neck', /(?<![a-z])neck/], ['shoulder', /(?<![a-z])shoulder/], ['elbow', /(?<![a-z])elbow/], ['wrist', /(?<![a-z])wrist/],
  ['hip', /(?<![a-z])hips?(?=pain|hurt|(?![a-z]))/], ['knee', /(?<![a-z])knee/], ['ankle', /(?<![a-z])ankle/],
  ['back', /(?<![a-z])(?:lower|upper)?back(?=pain|hurt|(?![a-z]))/],   // last, because "back" is also an ordinary word
];

/** A guess to fill in the pain question, or null. A hit never acts by itself. */
export function painWords(text: string): { area: BodyArea | null; urgent: boolean } | null {
  const plain = text.normalize('NFC').toLowerCase().replace(/[\u2018\u2019`]/g, '\'').replace(/(?<=\p{L})[-\u2010\u2011](?=\p{L})/gu, ' ').replace(/\s+/g, ' ');
  const has = (patterns: RegExp[], where = plain) => patterns.some((pattern) => pattern.test(where));
  const hurts = has(PAIN);
  const urgent = has(URGENT, plain.replace(FORM_CUES, ' ; ')) || (hurts && has(CHEST));
  if (!urgent && !hurts) return null;
  return { area: AREAS.find(([, pattern]) => pattern.test(plain))?.[0] ?? null, urgent };
}
