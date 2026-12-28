import { painWords } from './pain-words';

// Only for the short call, where a question about pain is asked by voice and a needless one ends the talk. Notes and logs
// keep the plain word list. What is not clearly denied counts as pain.

const PART = '(?:neck|shoulder|elbow|wrist|back|hip|knee|ankle|chest|leg|arm|foot|joint|body|muscle|tummy|stomach|head)s?';
/** A denial must end here, or go on with something that adds nothing to it. */
const END = `(?: (?:at all|anywhere|today|tonight|now|right now))*(?: in (?:my|the|any) (?:(?:left|right|lower|upper) )?${PART})?(?: at all)?(?= *[,.;!?।]| (?:and|but|just|so)(?![a-z])|$)`;
/** [SPEAKER] The same in Hindi and Tamil. */
const END_TOO = '(?= *[,.;!?।]| (?:aur|lekin|par|magar|aana|aanaal?|but|और|लेकिन|पर|मगर|ஆனா|ஆனால்)(?![\\p{L}\\p{M}])|$)';
/** "My knee", but never a pain word in the place of the knee. */
const WHO = `(?:(?:it|that|this|everything|(?:my|the) (?:(?:left|right|lower|upper) )?${PART}) )?`;
const DENIED = [
  `(?<![a-z])(?:there is |there's |i have |i had |i feel |i felt |with )?(?:no|without|without any|not any|zero) (?:(?:real|${PART}) )?(?:pains?|aches?|injur(?:y|ies)|cramps?|swelling|bleeding|dizziness|giddiness|fainting|breathlessness)${END}`,
  `(?<![a-z])(?:i )?(?:do not|don't|did not|didn't) (?:have|feel) any (?:${PART} )?(?:pains?|aches?|injur(?:y|ies))${END}`,
  `(?<![a-z])(?:nothing|nowhere)(?: is| was)?(?: really)? (?:hurts?|hurting|pains?|paining|painful)(?: me)?${END}`,
  `(?<![a-z])${WHO}(?:does not|doesn't|did not|didn't|is not|isn't|was not|wasn't|not) (?:hurt|hurting|pain|paining|painful)${END}`,
  `(?<![a-z])(?<!(?:not|isn't|wasn't|never|almost|nearly|mostly) )(?:pain[- ]?free|painless)${END}`,
  // [SPEAKER] kahin dard nahi hai, koi dard nahi; vali edhuvum illa, entha valiyum illai, pain onnum illa
  `(?<![a-z])(?:(?:kahin|kahi|koi|kuch|bilkul|bhi) )*(?:dard|takleef|pain) (?:bhi )?(?:nahi|nahin|nahee)(?: (?:hai|he|ho raha|ho raha hai|hota|hota hai))?${END_TOO}`,
  `(?<![a-z])(?:(?:entha|endha|edhuvum|engayum|engeyum) )*(?:vali|valiyum|pain) (?:(?:edhuvum|ethuvum|onnum|onnume|engayum|ellam) )*(?:illa|illai|ille)${END_TOO}`,
  `(?<!\\p{L})(?:(?:कहीं|कोई|कुछ|बिल्कुल|बिलकुल|भी) )*दर्द (?:भी )?(?:नहीं|नही)(?: (?:है|हो रहा|हो रहा है|होता|होता है))?${END_TOO}`,
  `(?<!\\p{L})(?:(?:எந்த|எதுவும்|எங்கயும்|எங்கேயும்) )*வலி(?:யும்|யே)? (?:(?:எதுவும்|ஒண்ணும்|எங்கயும்) )*(?:இல்ல|இல்லை|இல்லைங்க)${END_TOO}`,
].map((pattern) => new RegExp(pattern.normalize('NFC'), 'gu'));

/** In a sentence with a denial, or after it, these can take it back: "no pain, only in my knee". */
const TIRED = '(?! (?:(?:a|very|so|bit|little) )*(?:tired|sleepy|exhausted|hungry|thirsty|sweaty|sweating|warm|hot|stressed|busy|worn out|out of breath|breathless)(?![a-z]))';
const TAKEN_BACK = new RegExp([
  '(?<![a-z])(?:except|until|till|unless|before|at first|earlier|yesterday|apart from|other than|besides|more than|sometimes|when|while|if|almost|nearly|mostly|hardly|barely|started|wish|hope|not sure|maybe|think|say)(?![a-z])',
  `(?<![a-z])(?:only|slight|slightly|some|a little|a bit)(?![a-z])${TIRED}`,
  `(?<![a-z])${PART}(?![a-z])`,
  // [SPEAKER] only, a little, before
  '(?<![a-z])(?:sirf|bas|thoda|thodi|pehle|kabhi|mattum|konjam|munnadi|appappo)(?![a-z])|सिर्फ|बस|थोड|पहले|कभी|மட்டும்|கொஞ்சம்|முன்னாடி|அப்பப்ப',
].join('|').normalize('NFC'));
/** Names of moves that hold a part of the body. */
const MOVES = /(?<![a-z])(?:leg (?:raise|lift)s?|(?:hip|glute) (?:raise|bridge)s?|shoulder press(?:es)?|chest press(?:es)?|knee push[- ]?ups?)(?![a-z])/g;

const BREATH = /(?<![a-z])(?:(?:i am|i'm|i was|just|still|a bit|a little|bit|little|very|so|really) )*(?:out of breath|breathless)(?![a-z])/g;
/** Being out of breath is usual after a workout, unless it does not end or something is felt with it. */
const NOT_USUAL = /(?<![a-z])(?:still|since|even|rest|resting|sitting|lying|hours?|minutes?|can ?not|can't|could ?not|couldn't|never|worse|stop|stops|stopping|won't|suddenly|chest|heart|arm|jaw|dizzy|sick|blue|help)(?![a-z])/;

export type Pain = 'none' | 'ask' | 'urgent';

/** What the coach does with an answer: goes on, asks about pain, or gives the urgent advice at once. */
export function painIn(told: string): Pain {
  const text = told.normalize('NFC').toLowerCase().replace(/[\u2018\u2019]/g, '\'').replace(/\s+/g, ' ').trim();
  if (painWords(text) === null) return 'none';
  let left = text;
  let isDenied = false;
  for (const denied of DENIED) left = left.replace(denied, () => {
    isDenied = true;
    return ' # ';
  });
  if (isDenied) {
    // From the first sentence with a denial on. What was said before it is only looked at for pain words.
    const from = Math.max(...['.', '!', '?', ';'].map((sign) => left.lastIndexOf(sign, left.indexOf('#')))) + 1;
    if (TAKEN_BACK.test(left.slice(from).replace(MOVES, ' '))) left = text;
  }
  left = left.replaceAll('#', ',');
  const pain = painWords(left);
  if (!pain) return 'none';
  if (!pain.urgent) return 'ask';
  if (NOT_USUAL.test(left)) return 'urgent';
  const calm = left.replace(BREATH, ' , ');
  return calm !== left && !painWords(calm)?.urgent ? 'ask' : 'urgent';
}
