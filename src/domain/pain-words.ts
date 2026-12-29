import { feelsOdd } from './odd-feelings';
import { inLatin } from './own-letters';
import type { BodyArea } from './types';

// When unsure, ask: a needless question is better than a missed report. So words match with any ending and in
// joined spellings, and unrelated words are left out by name. A speaker must check the Tamil and Hindi parts.

/** Places where soreness is more than a tired muscle. "My legs are sore" or "burning" is what training feels like, so legs and arms are not here. */
const PLACE = '(?:neck|shoulders?|elbows?|wrists?|back|spine|hips?|knees?|ankles?|heels?|shins?|groin|joints?|ribs?)';
const ANY_PART = `(?:${PLACE}|chest|head|legs?|arms?|hands?|f(?:oo|ee)t|toes?|fingers?|thighs?|cal(?:f|ves)|hamstrings?|muscles?|stomach)`;
const SIDE = '(?:(?:left|right|lower|upper) )?';
const IS = "(?:'s)?(?: (?:is|are|was|were|feels?|felt|feeling|got|gets|getting|has|have|been|still|just|really|so|very|too|a|bit|little|also|now|suddenly|started)){0,5}";
const FELT = [
  `${PLACE}${IS} (?:sore|achy|aching|ached?|aches|stinging|stings?|throbbing|throbs?|on fire)`,
  `(?:sore|aching|achy|stinging|throbbing) ${SIDE}${PLACE}`,
  `(?:back|knee|neck|head|stomach|tummy|tooth|shoulder|joint|chest|heart) ?ach(?:e|ing)[a-z]*`,
  // Both shoulders burn in every plank. One shoulder, a knee or the back should not.
  `(?:neck|shoulder|elbow|wrist|back|spine|hip|knees?|ankle|joint)${IS} burn(?:ing|s)`,
  `${ANY_PART}(?:'s| (?:is|are|was|were))(?: (?:just|really|still|absolutely)){0,2} killing me`,
  `(?:stinging|burning|sharp|stabbing|shooting|throbbing)(?: (?:feeling|sensation))? (?:in|inside|down|through) (?:my|the) ${SIDE}${PLACE}`,
  `something (?:just )?(?:popped|snapped|tore|ripped|cracked|gave way|pulled)`,
  `(?:popped|snapped|cracked|a pop|a snap|a crack|a click) (?:in|inside) (?:my|the) ${SIDE}${ANY_PART}`,
  `my ${SIDE}${ANY_PART} (?:just )?(?:popped|snapped|gave way|gave out|locked up)`,
  `pulled something`, `(?:strained|tore|tweaked|dislocated|fractured) (?:my|a|the) ${SIDE}${ANY_PART}`, `rolled my ${SIDE}ankle`,
].map((words) => new RegExp(`(?<![a-z])(?:${words})(?![a-z])`));
/** [SPEAKER] Sore, stiff, burning or swollen, with the place. Then a pulled or cramped muscle. */
const OWN_FELT = [
  /(?:घुटन|कमर|पीठ|गर्दन|कंध|कलाई|टखन|कोहन|जोड)[\p{L}\p{M}]* (?:[\p{L}\p{M}]+ ){0,2}?(?:जलन|अकड|सूज|चुभ|तकलीफ|दिक्कत)/u, /(?:नस|मांसपेश|माँसपेश|मसल)[\p{L}\p{M}]* (?:[\p{L}\p{M}]+ )?(?:खिंच|चढ|अकड)/u, /(?<!\p{L})(?:ऐंठन|सूजन)/u,
  /(?:முட்டி|முழங்கால|முதுகு|கழுத்து|தோள்|இடுப்பு|கணுக்கால|மணிக்கட்டு|மூட்டு)[\p{L}\p{M}]* (?:[\p{L}\p{M}]+ ){0,2}?(?:எரி[யச]|பிடிச்சு|பிடிச்சி|புடிச்சு|புடிச்சி|பிடிப்பு|வீங்கி|வீக்க)/u, /(?:தசை|நரம்பு)[\p{L}\p{M}]* (?:[\p{L}\p{M}]+ )?(?:பிடிச்சு|புடிச்சு|பிடிப்பு|இழுத்து)/u,
  /(?<![a-z])(?:kamar|peeth|gardan|ghutn[aeo])[a-z]* (?:[a-z]+ ){0,2}?(?:jalan|akad|akda|sooj|suj)/, /(?<![a-z])nas (?:chadh|khinch)/, /(?<![a-z])(?:mutti|muthugu|mudhugu|kazhuthu|iduppu) (?:[a-z]+ ){0,2}?(?:eri[yc]|p[iu]dich|veeng)/,
];

/** Latin letters: `(?<![a-z])` is the start of a word. Without it the word may be joined to one before it. */
const PAIN = [
  /(?<!(?<![a-z])s|cam)pain(?!t)/,                 // kneepain; not paint, painting, Spain or campaign
  /(?<!yog)hurt|injur/,                            // not yoghurt
  /vali(?:k|ch)[a-z]*/,                            // valikkudhu, valichudhu
  /(?<!deepa|dipa)vali(?:ya+)?(?![a-z])/,          // nenjuvali, not the festival Deepavali
  /(?<!stan)dard(?![a-z])/,                        // kamardard, not standard
  /வலி(?!மை|யுறுத்)/,                               // நெஞ்சுவலி; not வலிமை (strength) or வலியுறுத்து (insist)
  /दर्द/,
  /(?<![a-z])cramp/, /(?<![a-z])sprain/, /(?<![a-z])(?:swollen|swelling)/, /(?<![a-z])bleed(?:ing|s)?(?![a-z])/, /(?<![a-z])vomit/,
  /(?<![a-z])pulled (?:a|my) (?:(?:left|right) )?(?:muscle|hamstring|groin|calf)/,
  // Not a twisted crunch.
  /(?<![a-z])twisted (?:(?:my|the|an|a|left|right) ){0,2}(?:ankle|knee|wrist|foot|leg|arm|elbow|shoulder|neck|back|finger|toe)/,
  /(?<![a-z])(?:ankle|knee|wrist|foot|leg|arm|elbow|shoulder|neck|back|finger|toe) (?:(?:got|is|was|has) ){1,2}twisted/,
  // [SPEAKER] dukh raha hai, dukhta hai; moch aa gayi; chot lagi; sulukku. Not dukhi (sad), choti (small) or mocha.
  /(?<![a-z])dukh ?(?:ra|ta|ti|te|ne)/, /(?<![a-z])(?:moch|chot)(?![a-z])/, /दुख(?!ी|द)/, /(?<!\p{L})(?:मोच|चोट)(?!ी|ा)/u, /(?<![a-z])sul+uk+u/, /சுளுக்/,
  // Numb, also from ordinary effort. "Marathu pose" is the tree pose.
  /(?<![a-z])numb(?!e?r)/, /(?<![a-z])tingl/, /pins and needles/, /(?<![a-z])no feeling in/, /(?<![a-z])(?:arm|hand|finger|foot|leg|toe)s? (?:(?:fell|went|is|was|are|were|has|have|had|gone|go) ){1,2}(?:asleep|dead)(?![a-z])/,
  // [SPEAKER] maruthu pochu, marathu pochu; sunn ho gaya, sunn pad gaya, jhunjhuni
  /(?<![a-z])mar[ua]t+h+u ?p?po(?!s)/, /மர[ுூ]?த்து(?:ப்)? ?போ/, /(?<![a-z])sunn?(?: sa)? (?:ho|pad|par) ?(?:ga|ra|ja)/, /(?<![a-z])jh[ua]n ?jh[ua]n/, /सुन्न/, /झु?नझु?न/,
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
  /(?<![a-z])(?:th?al(?:a|ai|e)|head)(?: [a-z]+){0,2}? ?su(?:t+h*(?:t+h+)?r?)(?:[iu]t?dh?[iu]|[iu]t?th?[iu](?![a-z])|[iu]ch|iya|u va|i ?(?:[dr][iu]ch|p?po[cgiy])|al(?![a-z])|una(?![a-z])|[ua]ra(?![a-z]))/,
  /(?<![a-z])[kg]iru ?[kg]iru/, /(?<![a-z])mayakk?[au](?!r)/,
  // [SPEAKER] தலை லேசா சுத்துது, சுத்திடுச்சு, சுத்திருச்சு, சுத்தி போச்சு, சுற்றியது
  /தலை(?:ச்)? ?(?:[\p{L}\p{M}]+ ){0,2}?(?:சுத்து[தறச]|சுத்தற|சுற்று[தகவ]|சு(?:த்தி|ற்றி)(?:ப்)? ?(?:டுச்|டிச்|ருச்|ரிச்|போ|யது))/u,
  // [SPEAKER] sar chakra raha hai, sar halka lag raha hai
  /(?<![a-z])s[ai]r (?:[a-z]+ ){0,2}?(?:chakraa? (?:ra|ga)|chakra(?:ne|ya|ata)|halka (?:sa )?(?:lag|ho))/, /(?<!\p{L})(?:सिर|सर) (?:[\p{L}\p{M}]+ ){0,2}?(?:चकरा|हल्का लग)/u,

  // Mixed with English: head romba suthudhu is above. [SPEAKER] head ghoom raha hai, eyes iruttu
  /(?<![a-z])head (?:[a-z]+ ){0,2}?(?:gh(?:oo|u)m|chakra)/, /(?<![a-z])eyes? (?:[a-z]+ ){0,2}?(?:irut|irund(?!h)|kat+u(?:dh|th|ch)|andh?er)/,
  // White, narrow, tilting: the moments before somebody faints.
  /(?<![a-z])(?:everything|vision|eyes|sight|it all|all) (?:(?:just|is|was|went|goes|got|turned|started|going|getting|a|bit|little|all) ){1,4}(?:white|gr[ae]y|hazy|fuzzy|dim|narrow|foggy)(?![a-z])/,
  /(?<![a-z])tunnel(?:led)? vision/, /(?<![a-z])vision (?:(?:is|was|started) )?(?:narrow|clos|fad|tunnel|doubl)/, /(?<![a-z])(?:double vision|seeing double|saw double|whited out|gr[ae]yed out)/,
  /(?<![a-z])(?:room|floor|ground|walls?|world|everything) (?:(?:is|was|were|started|felt|like|kept|it) ){0,3}(?:tilt|sway|rock(?:ing|ed)|wobbl|tipping)/,
  // The legs do not hold. Shaking legs are ordinary.
  /(?<![a-z])legs? (?:(?:just|both|suddenly|almost|nearly) ){0,2}(?:gave (?:way|out|up|in)|giving (?:way|out)|buckl|went (?:weak|from under)|would ?n[o']?t hold|could ?n[o']?t hold)/,
  /(?<![a-z])(?:could ?not|couldn'?t|can ?not|can'?t) (?:stand|stay) (?:up(?: (?:any|for|after|because))?|upright|on my feet)(?![a-z])/,
  // [SPEAKER] kaal thalarndhu pochu, nikka mudiyala; pair jawab de gaye, khada nahi ho pa raha
  /(?<![a-z])kaa?l (?:[a-z]+ )?th?alar/, /(?<![a-z])nikk?a (?:[a-z]+ )?mud(?:i|iy)[a-z]{0,2}l/, /நிக்க ?(?:வே )?முடிய(?:ல|வி)/, /(?<![a-z])(?:pair|taa?ng(?:en)?|paa?on) (?:[a-z]+ )?jawaa?b/, /(?<![a-z])khad[aie] (?:nahi|nahin) (?:ho|raha|reh)/,

  // Falling, or nearly. A question after a fall is right also when it was only a wobble.
  /(?<![a-z])(?:nearly|almost|about to|going to|felt like|feel like|thought i would|thought i will) (?:fell|fall(?:ing)?|collaps[a-z]*|toppl[a-z]*|tipped over|keeled over|drop down)(?! (?:asleep|short|behind))(?![a-z])/,
  /(?<![a-z])(?:i|and|then) (?:just )?fell(?! (?:asleep|short|behind|in|into|off|back|to \d))(?![a-z])/, /(?:^|[.,;!?] ?|(?<![a-z])(?:i|we|and|then|so|but|just|also|nearly|almost|suddenly) )fell (?:down|over|on (?:the|my)|to the (?:floor|ground))(?![a-z])/, /(?<![a-z])fell on my /, /(?<![a-z])(?:collapsed|toppled|keeled over)/,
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

  // [SPEAKER] breath edukka mudiyala, breathing romba kashtam, breath nahi aa rahi
  /(?<![a-z])breath(?:ing|e)?(?: [a-z]+){0,2}? (?:mud(?:i|iy)[a-z]{0,2}l|ka(?:sh|s)h?ta|varala|nahi|mushkil|dikkat|takleef|vaang)/,

  // The heart. "Beating fast" is ordinary after a set, unless it does not stop.
  /(?<![a-z])heart (?:(?:is|was|started|kept|just|still|felt|like|really|so) ){0,4}(?:rac(?:ing|ed)|pound|thump|flutter|skip|jump(?:ing|ed)|irregular)/, /(?<![a-z])(?:racing|pounding|irregular) heart/,
  /(?<![a-z])heart ?(?:beat|rate)? [^.;!?]{0,40}?(?:would|did|does|will|could) ?(?:not|n'?t) (?:slow|settle|calm|stop|come down|go down)/,
  // [SPEAKER] nenju romba adikkudhu, heart vegama adikkudhu; dil zor se dhadak raha, dhadkan tez
  /(?<![a-z])(?:nenj[a-z]*|idh?aya[a-z]*|heart)(?: [a-z]+){0,3}? (?:adik+(?:udh?|uth?|ir)|adich+[iu]|thudik|dhadak)/, /(?:நெஞ்ச|இதய)[\p{L}\p{M}]* (?:[\p{L}\p{M}]+ ){0,3}?(?:அடிக்கு|அடிச்ச|துடி)/u,
  /(?<![a-z])dil (?:[a-z]+ ){0,3}?(?:dhadak|ghabra)/, /(?<![a-z])dhadkan (?:[a-z]+ ){0,2}?(?:tez|badh|ruk)/, /दिल (?:[\p{L}\p{M}]+ ){0,3}?(?:धडक|घबरा)/u, /धडकन (?:[\p{L}\p{M}]+ ){0,2}?(?:तेज|बढ)/u,

  // The chest without a word for pain. "Nenju nimirndhu" is a cue. "Bhari" needs "feels", because dumbbells are heavy.
  /(?<![a-z])chest (?:discomfort|(?:is|was|feels?|felt) (?:uneasy|uncomfortable|strange|weird))/, /(?<![a-z])discomfort (?:in|around|across) (?:my |the )?chest/, /(?<![a-z])palpitation/,
  // [SPEAKER] chest romba tight ah irundhuchu, chest la pressure, chest mein bhaari. Without such a word "chest heavy" is about weights.
  /(?<![a-z])chest (?:(?:la|le|kulla|mein|me|mai|romba|konjam|rombave|lesa|oru|madh?iri|bahut|thoda|thodi|kaafi|ekdum|full|ah|aa) ){1,4}(?:tight|heavy|pressure|jam|block|weight|burn|adaik|eri[cy]|bh?aa?ram|bhaa?ri|jal|dabaa?[vw])/,
  // [SPEAKER] nenju adaikkudhu, erichal, eriyudhu, bharama, pidikkudhu, padapadanu
  /(?<![a-z])nenj[a-z]*(?: [a-z]+){0,2}? (?:adaik|adach|eri(?:c|y)|bh?aa?ram|p[iu]dik+(?:udh?|uth?|u?ch)|pada ?pada|pata ?pata)/,
  /நெஞ்ச[\p{L}\p{M}]* (?:[\p{L}\p{M}]+ ){0,2}?(?:அடை|எரி|பார|பிடி(?:க்கு[தற]|ச்ச)|படபட|பட பட)/u,
  // [SPEAKER] seene mein jalan, bhaaripan, dabav, jakdan; ghabrahat
  /(?<![a-z])(?:seen[ea]|chh?aa?th?i)(?: (?:me|mein|main|mai|pe|par))?(?: [a-z]+){0,2}? (?:jalan|bhaa?ripan|bhaa?ri (?:lag|ho|hai)|dabaa?[vw]|jaka?d)/, /(?<![a-z])ghabraa?ha?a?t/,
  /(?:सीन[ेा]|छाती)(?: में| पर)?(?: [\p{L}\p{M}]+){0,2}? (?:जलन|भारीपन|भारी (?:लग|हो|है)|दबाव|जकड)/u, /घबराहट/,
];

/** Losing the balance is urgent as well, but it is ordinary in a move that trains it, and then it does not count. */
const LOST_BALANCE = [
  /(?<![a-z])(?:lost|losing|lose|could ?not keep|couldn'?t keep) (?:all )?(?:my |the )?balance/, /(?<![a-z])off balance/, /(?<![a-z])unsteady/, /(?<![a-z])had to (?:hold|grab|lean on|catch)(?: on to| onto)? (?:the |a )?(?:wall|door|chair|table|railing)/,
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
  const plain = inLatin(text).normalize('NFC').toLowerCase().replace(/[\u2018\u2019`]/g, '\'').replace(/(?<=\p{L})[-\u2010\u2011](?=\p{L})/gu, ' ').replace(/\s+/g, ' ');
  const has = (patterns: RegExp[], where = plain) => patterns.some((pattern) => pattern.test(where));
  const hurts = has(PAIN) || has(FELT) || has(OWN_FELT) || feelsOdd(plain);
  const urgent = has(URGENT, plain.replace(FORM_CUES, ' ; ')) || has(NEARLY_FAINTED) || (has(LOST_BALANCE) && !BALANCE_MOVE.test(plain)) || (hurts && has(CHEST));
  if (!urgent && !hurts) return null;
  return { area: AREAS.find(([, pattern]) => pattern.test(plain))?.[0] ?? null, urgent };
}
