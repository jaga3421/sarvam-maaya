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

/**
 * Urgent alone too: the ways to say that somebody nearly fainted, fell, could not breathe or felt it in the chest.
 * Tamil and Hindi in Latin letters have no fixed spelling, so the sounds that people mix up are left open: t, th and
 * tth, u and oo, zh and l. [SPEAKER] marks what somebody who speaks the language every day must still read.
 */
const NEARLY_FAINTED = [
  // Dark before the eyes. "Kanna katti" is a blindfold, so "katti" needs one of the endings for "it happened".
  /(?<![a-z])(?:dark(?:ness)?|black) (?:before|in front of) (?:my |the )?eyes/, /(?<![a-z])eyes (?:blacked|went blank)/,
  /(?<![a-z])(?:saw|seeing|see) (?:(?:some|little|black|dark|white) )*(?:stars|spots|black|dots)(?![a-z])/,
  /(?<![a-z])(?:vision|eyes|sight) (?:(?:is|was|were|went|got|became|getting|a|bit|little|very|all) ){0,4}blur/, /(?<![a-z])blur(?:red|ry) (?:vision|sight|eyes)/,
  /(?<![a-z])(?:could ?not|couldn'?t|can ?not|can'?t) see (?:anything|for a|properly|clearly)/,
  // [SPEAKER] kannu katti pochu, kattiduchu, kattidichu, kattiruchu, katikichu; irundu pochu; mangiduchu, mangala; theriyala
  /(?<![a-z])kann?(?:a|ai|u|ula)?(?: [a-z]+){0,2}? ?kat+i ?(?:p?po[cgiy]|[dr][ui]?ch|[dr][ui]ch|kic?ch|ki?ch|t+[ue](?![a-z]*n))/,
  /(?<![a-z])kann?(?:a|ai|u|ula)? (?:[a-z]+ ){0,2}?(?:kat+u(?:dh|th|d|ch)|irund(?!h)|mang(?:i|al|u)|theriya(?:la|le|lai)(?![a-z]))/,
  // [SPEAKER] கட்டிப் போச்சு, கட்டிடுச்சு, கட்டிருச்சு, இருண்டு, மங்கலா, தெரியல
  /கண்ண?[ைு]?(?:க்)? ?(?:[\p{L}\p{M}]+ ){0,2}?(?:கட்டு[தசற]|கட்டுச்|கட்டி(?:ப்)? ?(?:போ|டுச்|டிச்|ருச்|ரிச்|க்கிச்)|இருண்ட|இருட்ட|மங்க|தெரியல)/u,
  // [SPEAKER] aankhon ke saamne (achanak) andhera, kaala
  /(?<![a-z])aa?n?kh(?:on?|en|e)? (?:ke|k|ki) (?:saa?mne?y?|aa?ge) (?:[a-z]+ ){0,2}?(?:andh?e|kaa?la)/, /(?<![a-z])andh?era (?:sa |saa )?ch+h?aa?/,
  /आ(?:ँ|ं)खों के (?:सामने|आगे) (?:[\p{L}\p{M}]+ ){0,2}?(?:अ(?:ँ|ं)धेर|काला)/u,

  // The head spins. "Head turning left and right" and "thala suthi" are exercises.
  /(?<![a-z])(?:head|room|world|everything) (?:(?:is|was|were|started|starts|kept|felt) (?:like )?){1,2}(?:turning|going round|going around|moving|reeling|swimming)(?! (?:to|left|right|side|slowly|well|smooth|fast|on|in))/,
  /(?<![a-z])(?:head|room|world|everything) (?:going|turning) (?:round and round|round|around)(?![a-z])/, /(?<![a-z])world (?:(?:is|was|started) )?spin/,
  // [SPEAKER] thala suthudhu, sutthudhu, suththudhu, suthidhu, suthiduchu, suthi pochu, suthuna madhiri; giru giru; mayakka
  /(?<![a-z])th?al(?:a|ai|e)(?: [a-z]+){0,2}? ?su(?:t+h*(?:t+h+)?r?)(?:[iu]t?dh?[iu]|[iu]t?th?[iu](?![a-z])|[iu]ch|iya|u va|i ?(?:[dr][iu]ch|p?po[cgy])|al(?![a-z])|una(?![a-z])|[ua]ra(?![a-z]))/,
  /(?<![a-z])[kg]iru ?[kg]iru/, /(?<![a-z])mayakk?[au](?!r)/,
  // [SPEAKER] தலை லேசா சுத்துது, சுத்திடுச்சு, சுத்திருச்சு, சுத்தி போச்சு, சுற்றியது
  /தலை(?:ச்)? ?(?:[\p{L}\p{M}]+ ){0,2}?(?:சுத்து[தறச]|சுத்தற|சுற்று[தகவ]|சு(?:த்தி|ற்றி)(?:ப்)? ?(?:டுச்|டிச்|ருச்|ரிச்|போ|யது))/u,
  // [SPEAKER] sar chakra raha hai, sar halka lag raha hai
  /(?<![a-z])s[ai]r (?:[a-z]+ ){0,2}?(?:chakraa? (?:ra|ga)|chakra(?:ne|ya|ata)|halka (?:sa )?(?:lag|ho))/, /(?<!\p{L})(?:सिर|सर) (?:[\p{L}\p{M}]+ ){0,2}?(?:चकरा|हल्का लग)/u,

  // Falling, or nearly. A question after a fall is right also when it was only a wobble.
  /(?<![a-z])(?:nearly|almost|about to|going to|felt like|feel like|thought i would|thought i will) (?:fell|fall(?:ing)?|collaps[a-z]*|drop down)(?! (?:asleep|short|behind))(?![a-z])/,
  /(?<![a-z])(?:i|and|then) (?:just )?fell(?! (?:asleep|short|behind|in|into|off|back|to \d))(?![a-z])/, /(?<![a-z])fell (?:down|over|on (?:the|my)|to the (?:floor|ground))(?![a-z])/, /(?<![a-z])collapsed/,
  // [SPEAKER] vizhundhuten, vilundhuten; vizha ponen, vila poiten, vizha paathen; vizhura madhiri
  /(?<![a-z])v[iu](?:zh|l)un(?:th|dh|d|t)/, /(?<![a-z])v[iu](?:zh|l)a ?(?:po[ngiy]|paa?[rt])/, /(?<![a-z])v[iu](?:zh|l)[ua]g?i?ra ?maa?[dt]h?[iu]ri/,
  // [SPEAKER] விழுந்துட்டேன், விழப் போனேன், விழுற மாதிரி
  /விழுந்த/, /விழ(?:ப்)? ?(?:போ|பா)/, /விழ(?:ு?ற|ுகிற) மாதிரி/,
  // [SPEAKER] girte girte bacha, gir gaya, gir pada, girne wala, girne laga
  /(?<![a-z])gir(?:te girte|te(?: [a-z]+)? bach| ga(?:y|i|e)| pad|ne (?:wa|la|hi))/, /गिर(?:ते गिरते|ते(?: [\p{L}\p{M}]+)? बच| ?गय| ?गई| ?पड|ने (?:वाल|लग|ही))/u,

  // Breath. "Moochu vaangudhu" is what "saans phool" and "out of breath" say, and those ask as well.
  /(?<![a-z])gasp(?:ing|ed|(?= for))/, /(?<![a-z])(?:could ?not|couldn'?t|can ?not|can'?t) get (?:any |enough )?air/, /(?<![a-z])suffocat/,
  // [SPEAKER] moochu, muchu, moochhu with: vida mudiyala, mudila, vaangudhu, muttudhu, adaikkudhu, thinarudhu, kashtam, varala
  /(?<![a-z])(?:m(?:oo|uu|u|o)c?ch+u|mooch)[a-z]*(?: [a-z]+){0,3}? (?:mud(?:i|iy)[a-z]{0,2}l|mudiyaa?[dt]|v?aa?ng(?!i (?:vid|vit))|mutt|adaik|adach|th?h?[ie]nar|ka(?:sh|s)h?ta|varala|varale|ninn|nikk)/,
  /(?<![a-z])saa?n?s(?:e|en|ein)?(?![a-z]).{0,25}?(?:nahi|nahee|takleef|dikkat|mushkil|pareshaa?ni|ph(?:oo?|u)l|fool|chad|ruk|atak|ghut)/, /(?<![a-z])d[ua]m ghut/,
  /स(?:ाँ|ां)स.{0,25}?(?:रुक|अटक|चढ|घुट)/, /दम घुट/,

  // The chest without a word for pain. "Nenju nimirndhu" is a cue. "Bhari" needs "feels", because dumbbells are heavy.
  /(?<![a-z])chest (?:discomfort|(?:is|was|feels?|felt) (?:uneasy|uncomfortable|strange|weird))/, /(?<![a-z])discomfort (?:in|around|across) (?:my |the )?chest/, /(?<![a-z])palpitation/,
  // [SPEAKER] nenju adaikkudhu, erichal, eriyudhu, bharama, pidikkudhu, padapadanu
  /(?<![a-z])nenj[a-z]*(?: [a-z]+){0,2}? (?:adaik|adach|eri(?:c|y)|bh?aa?ram|p[iu]dik+(?:udh?|uth?|u?ch)|pada ?pada|pata ?pata)/,
  /நெஞ்ச[\p{L}\p{M}]* (?:[\p{L}\p{M}]+ ){0,2}?(?:அடை|எரி|பார|பிடி(?:க்கு[தற]|ச்ச)|படபட|பட பட)/u,
  // [SPEAKER] seene mein jalan, bhaaripan, dabav, jakdan; ghabrahat
  /(?<![a-z])(?:seen[ea]|chh?aa?th?i)(?: (?:me|mein|main|mai|pe|par))?(?: [a-z]+){0,2}? (?:jalan|bhaa?ripan|bhaa?ri (?:lag|ho|hai)|dabaa?[vw]|jaka?d)/, /(?<![a-z])ghabraa?ha?a?t/,
  /(?:सीन[ेा]|छाती)(?: में| पर)?(?: [\p{L}\p{M}]+){0,2}? (?:जलन|भारीपन|भारी (?:लग|हो|है)|दबाव|जकड)/u, /घबराहट/,
];

/** Losing the balance is urgent as well, but it is ordinary in a move that trains it, and then it does not count. */
const LOST_BALANCE = [
  /(?<![a-z])(?:lost|losing|lose|could ?not keep|couldn'?t keep) (?:all )?(?:my |the )?balance/, /(?<![a-z])off balance/, /(?<![a-z])unsteady/,
  // [SPEAKER] balance pochu, poiduchu, illa; thadumaariten; thalladudhu; balance bigad gaya; ladkhada gaya
  /(?<![a-z])balance (?:[a-z]+ )?(?:poch|poi[dr]|pogudh?u|poy|illama|bigad|bigd|kho (?:ga|di))/, /(?<![a-z])th?adumaa?r/, /(?<![a-z])th?all?aa?d[uia]/, /(?<![a-z])lad ?kh?ada/,
  /பேலன்ஸ் ?(?:போ|இல்லாம)/, /தடுமா/, /தள்ளாட/, /लड.?खड/, /(?:बैलेंस|संतुलन) (?:बिगड|खो)/,
];
const BALANCE_MOVE = /(?<![a-z])(?:tree|vrikshasana|warrior|virabhadrasana|(?:one|single) leg|balanc(?:e|ing) (?:pose|move|exercise|practice)|oru kaa?l|ek pair)(?![a-z])|ஒரு கால|एक पैर/;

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
  const urgent = has(URGENT, plain.replace(FORM_CUES, ' ; ')) || has(NEARLY_FAINTED) || (has(LOST_BALANCE) && !BALANCE_MOVE.test(plain)) || (hurts && has(CHEST));
  if (!urgent && !hurts) return null;
  return { area: AREAS.find(([, pattern]) => pattern.test(plain))?.[0] ?? null, urgent };
}
