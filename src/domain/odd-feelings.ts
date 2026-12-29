// A joint, the neck, the back or the chest that feels odd, without a word for pain: "my knee clicks when I squat", "is it
// normal that my neck is stiff?". The model that senses pain misses many of these, and no lower limit helps, because "so
// tired today" gets the same number. Legs and arms are not here: they burn and are stiff from training. [SPEAKER]

/** With "my" or "the" for the back, because "I am back" is no part of the body. Not the name of a move, such as a shoulder press. */
const ENGLISH = "(?:(?:neck|shoulder|elbow|wrist|spine|hip|knee|ankle|joint|chest)s?|(?<=(?:my|the|lower|upper|middle|bad|mer[aei]|en|मेर[ािीे]|என்|என்னோட) )back)(?:'s)?(?! (?:press|raise|bridge|thrust|push|tap|circle|roll|stretch|flexor|hinge|fl(?:y|ies)|row|extension|lunge|squat|curl|foot|leg|seat|day|exercise|workout|machine|button)[a-z]*)";
const PLACES = [
  ENGLISH, 'ghutn[aeo][a-z]*', 'kamar', 'peeth', 'gardan', 'kandh[aeo][a-z]*', 'kalaa?i', 'takhn[aeo]', 'kohni', 'mutt[iu](?:la|kku)?', 'moottu', 'mu(?:th|dh)ug[a-z]*', 'ka(?:zh|l)u(?:th|dh)[a-z]*', 'thol(?:u|la)?', 'idupp?[a-z]*', 'manikattu',
  '(?:घुटन|कमर|पीठ|गर्दन|कंध|कन्ध|कलाई|टखन|कोहन|जोड|छाती|सीन)[\\p{L}\\p{M}]*', '(?:முட்டி|முழங்கால|முதுக|கழுத்த|தோள|இடுப்ப|கணுக்கால|மணிக்கட்ட|மூட்ட|நெஞ்ச)[\\p{L}\\p{M}]*',
].join('|');
/** A cue says "back tight" and "elbows locked", so these need a verb. */
const ODD = [
  'weird', 'strange', 'funny', 'odd', 'stiff[a-z]*', 'puffy', 'swell[a-z]*', 'swollen', 'numb', 'click[a-z]*', 'crack(?:s|ing|ed)', 'pop(?:s|ping|ped)', 'grind(?:s|ing)', 'crunchy', 'nois[a-z]+', 'wobbl[a-z]*', 'unstable', 'bruised',
  '(?:feels?|felt|feeling|is|are|got) (?:(?:so|very|really|a|bit|little) )*(?:tight|locked)', '(?:feels?|felt|feeling) (?:(?:so|very|really|a|bit|little) )*(?:off|loose|different|wrong|like this|like that|this way)',
  "(?:not|[a-z]+n't) (?:(?:feel|feeling|look|quite|very|so) )*(?:right|stable|normal|good|okay|ok|fine)", 'is (?:it|this|that) (?:normal|usual|common|bad)',
  'aj(?:ee|i)b', 'aa?waa?[zj]', '(?:theek|thik|sahi) (?:nahi|nahin)', 'oru maa?(?:dh?|th?)iri', 'sat+h*(?:th)?am', 'sari ?(?:ya )?illa[a-z]*', 'tight(?:aa?)? (?:irukk?|lag|ho)[a-z]*',
  '(?:अजीब|अकड|सूज|आवाज|(?:ठीक|सही) नह|टाइट|स्टिफ|क्लिक|वियर्ड|वीयर्ड|स्ट्रेंज|नॉर्मल)[\\p{L}\\p{M}]*', '(?:வித்தியாச|விசித்திர|ஒரு மாதிரி|ஒருமாதிரி|சத்த|சரி ?யா? ?இல்ல|சரியில்ல|வீங்க|ஸ்டிஃப|ஸ்டிப்ப|டைட்ட|கிளிக்|க்ளிக்|வியர்ட|வீயர்ட|நார்மலா)[\\p{L}\\p{M}]*',
].join('|');
/** Words of the same part of a sentence. A "not" ends it: "my knee is not stiff" is no complaint. */
const between = (most: number, others = ''): string => `(?: (?!(?:not|no|never|without|[a-z]+n't${others})(?![a-z]))[\\p{L}\\p{M}\\p{N}']+){0,${most}}`;
const rule = (pattern: string): RegExp => new RegExp(`(?<![\\p{L}\\p{M}])(?:${pattern.normalize('NFC')})(?![\\p{L}\\p{M}])`, 'u');

const RULES = [
  rule(`(?:${PLACES})${between(6)} (?:${ODD})`), rule(`(?:${ODD})${between(4, '|exercises?|moves?|machine|workout')} (?:${PLACES})`),
  rule(`(?:wrong|problem|issue|trouble|off)(?: [a-z]+)? (?:with|in) (?:my|the) (?:(?:left|right|lower|upper) )?(?:${PLACES})`), rule(`bad (?:${ENGLISH})`),
];
/** The question after a comma: "it clicks in my knee when I squat, is that normal?". */
const ASKS_NORMAL = rule(`(?:${PLACES})[^.!?]{0,60}, is (?:it|this|that) (?:normal|usual|common|bad)`);
/** "Is it normal that my knees go over my toes?" is about form, when nothing else in it is odd. */
const FORM = /(?<![a-z])(?:is (?:it|this|that) (?:normal|usual|common|bad))(?=.*(?<![a-z])(?:toes|straight|bend|bent|round(?:ed)?|touch(?:es)?|floor)(?![a-z]))/g;
/** Nothing but the place, or a cry. */
const ALONE = [rule(`^\\W*(?:(?:ah|oh|and|மை|my|mer[aei]|en|मेर[ािीे]|என்|என்னோட) )*(?:my|mer[aei]|en|मेर[ािीे]|என்|என்னோட) (?:(?:left|right) )?(?:${PLACES})[^\\p{L}]*$`), /^\W*(?:ouch|ow+|aa?i?yy?o+|ஐயோ|அய்யோ|ஐயையோ)\W*$/u];

/** `plain` is in small letters, with one space between words. */
export function feelsOdd(plain: string): boolean {
  const said = plain.replace(FORM, ' ; ').replace(/,(?= ?(?:ah|oh))/g, '');
  return [...RULES, ASKS_NORMAL, ...ALONE].some((one) => one.test(said));
}
