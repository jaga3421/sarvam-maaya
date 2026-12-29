// The names of our moves in Hindi and Tamil letters, word by word, as people write them and as the speech service writes
// them. Each word becomes the English one, and then the usual search finds the move. [SPEAKER]

/** A dot under a letter, the half moon and joiners are often left out, and the nasal sign has two forms. */
export const loose = (text: string): string => text.normalize('NFD').replace(/[\u093C\u200C\u200D]/g, '').replace(/\u0901/g, '\u0902').normalize('NFC');

/** From the first letter on. What comes after a word, as in "ஸ்குவாட்டை", is its ending. */
const BEGIN: [english: string, words: string][] = [
  ['cat cow', 'कैट-?का[उऊ]|मार्जरी|கேட்-?க[ாௌ]வ?்?|மார்ஜாரி'], ['sit up', 'सिट-?अप|சிட்-?அப்'], ['push up', 'पु[शष]-?अप|दंड|डंड|பு[ஷஸ்]+்?-?அப்|தண்டால்'],
  ['lat pulldown', 'लै?ट-?पुल-?डाउन|லேட்-?புல்-?டவுன்'], ['pulldown', 'पुल-?डाउन|புல்-?டவுன்'],
  ['downward dog', 'अधोमुख|அதோ-?முக'], ['down', 'डाउन|டவுன்'], ['dog', 'डॉग|डाग|डोग|டாக்|டாஃக்'],
  ['squat', 'स्क्?[वु][ॉाैेॅ]?[ाॉ]?[टड]|बैठक|ஸ்க(?:ு|்)வா[டட]|ஸ்குவா[டட]|ஸ்க்வே?ா?ட்'], ['goblet', 'ग[ॉोाौ]ब्?ल[ेिै]?ट|[க][ாோ]ப்?[லள][ெேி]?ட்'],
  ['plank', 'प्ल[ैाे]ं?न?्?क|பி?்?ப?[லள][ாே]ங்க|ப்[லள][ாே]ங்க'], ['glute', 'ग्लूट|க்ளூட்|குளூட்|க்லூட்'], ['bridge', 'ब्रि?ज|सेतु|பி?்?ரிட்ஜ|ப்ரிட்ஜ|பிரிஜ்|சேது'],
  ['lunge', 'ल[ंन]्?ज|लांज|ல[ஞன]்[ச்ஜ]'], ['reverse', 'रिवर्स|ரி?வர்?ஸ்|ரிவெர்ஸ்|ரிவேர்ஸ்'], ['warrior', 'व[ॉाौ]रि[यए]र|वीरभद्र|வ?ா?ரியர்|வாரியர்|வீரபத்ர'], ['tree', 'ट्री|वृक्षासन|ட்ரீ|டிரீ|விருக்?்?[ஷட]ாசன'],
  ['child pose', 'चाइल्ड्?स?-?पो[जस]|बालासन|சைல்ட்ஸ?்?-?போஸ்|பாலாசன'], ['child', 'चाइल्ड|சைல்ட்'], ['pose', 'पो[जस]|போஸ்'],
  ['curl', 'कर्ल|கர்ல்|கேர்ல்'], ['biceps', 'बा[इय]सेप|பைசெப்'], ['shoulder', 'शोल्डर|ஷோல்டர்|சோல்டர்'], ['overhead', 'ओवर-?हेड|ஓவர்-?ஹெட்'], ['press', 'प्रे?स|ப்ரெஸ்|பிரெஸ்|பிரஸ்|ப்ரஸ்'],
  ['bent', 'बें?न?्?ट|பெண்ட்|பென்ட்'], ['over', 'ओवर|ஓவர்'], ['dumbbell', 'ड[ंम]्?बे?ल|டம்பெ?ல்|டம்பிள்'], ['row', 'रोइंग|ரோயிங்'], ['floor', 'फ्लोर|ஃப்?ளோர்|ஃபுளோர்|ப்ளோர்|பு?ளோர்'],
  ['chest', 'चेस्ट|செஸ்ட்'], ['machine', 'मशीन|மெஷின்|மெஷீன்|மிஷின்'], ['crunch', 'क्र[ंन]्?च|க்?கி?்?ர[ஞன]்[ச்]|க்ரஞ்ச|கிரஞ்ச|க்ரன்ச|கிரன்ச|க்ன்ஞ்ச'], ['leg', 'लेग|லெக்'],
  ['raise', 'रे[जस](?!्ट)|राइज|ரே[ஸஜ](?!்ட)|ரெ?ய்[ஸஜ]|ரை[ஸஜ]'], ['seated', 'सीटेड|சீட்டட்|சீடட்'], ['hamstring', 'हैमस्ट्रिंग|ஹாம்ஸ்ட்ரிங்'], ['lat', 'लैट|லேட்'], ['cat', 'कैट|கேட்'], ['knee', 'नी$|நீ$'],
];
/** Short ones only as whole words. */
const WHOLE: [string, string][] = [
  ['up', 'अप्?स?|அப்ஸ?்?'], ['push', 'पु[शष]|பு[ஷஸ]்'], ['sit', 'सिट|சிட்'], ['cow', 'का[उऊ]|काओ|கவ்?|கௌ|காவ்|கவு'], ['row', 'रो|रोज|ரோஸ?்?'], ['pull', 'पुल|புல்'], ['hip', 'हिप|ஹிப்'], ['wall', 'वॉल|वाल|வால்'], ['two', 'टू|டூ'],
];
const WORDS = [...WHOLE.map(([english, words]) => [english, new RegExp(`^(?:${loose(words)})$`, 'u')] as const), ...BEGIN.map(([english, words]) => [english, new RegExp(`^(?:${loose(words)})`, 'u')] as const)];

/** The sentence with the words of our moves in English. All others stay as they are. */
export const movesInEnglish = (sentence: string): string =>
  loose(sentence).replace(/[\p{Script=Devanagari}\p{Script=Tamil}\p{M}]+(?:-[\p{Script=Devanagari}\p{Script=Tamil}\p{M}]+)*/gu, (word) => {
    const whole = WORDS.find(([, words]) => words.test(word));
    if (whole && !word.includes('-')) return whole[0];
    if (whole && whole[0].includes(' ')) return whole[0];
    return word.split('-').map((part) => WORDS.find(([, words]) => words.test(part))?.[0] ?? part).join(' ');
  });

/**
 * Other moves that people name, and what tells one kind from another: a side plank is no plank. In whole
 * phrases, because the speech service writes "burpees" also as two words. [SPEAKER]
 */
const MORE: [english: string, words: string][] = [
  ['burpees', 'बर?्?पी[जस]?(?![\\p{L}\\p{M}])|பர்? ?ஃ?்?ப[ீி](?:ஸ்?|ஸஸ்)?(?![\\p{L}\\p{M}])|பர்ஃபீ'], ['jumping jacks', 'ज(?:ं|म्)पिंग जै?क|ஜம்பிங் ஜ[ாேெ]க்'], ['jump', 'ज(?:ं|म्)प|ஜம்ப்'],
  ['mountain climbers', 'मा?[उऊ]ं?न?्?टे?न क्ला[इय](?:ं|म्)ब|(?:மவு|மௌ|மவ)ண்ட[ேெ]?ன் ?க[ி்]?ளை?ம்ப|மலை ?ஏறுபவர்'], ['calf raise', 'க(?:வ்)?ஃப் ரெஸ்'], ['high knees', 'हाई ?नी[जस]?(?![\\p{L}\\p{M}])|ஹை ?நீ'],
  ['calf', 'का?ल?्?फ(?:्?स)?(?![\\p{L}\\p{M}])|கா?(?:ல்)?ஃ?ப?்?(?:ஸ்)?(?= (?:ரே|ரெ|ரை))'], ['side bend', 'सा[इय]ड बें?न?्?ड|சைடு? ?பெ[ணன]்ட்'], ['side', 'सा[इय]ड|சைட்|சைடு|ஸைடு'],
  ['sumo', 'सूमो|सुमो|सोमो|சுமோ|சூமோ'], ['split', 'स्प्लिट|ஸ்ப்ளிட்|ஸ்பிளிட்'], ['bulgarian', 'बल्गे|பல்கே'], ['single leg', 'सिंगल ?लेग|சிங்கிள் ?லெக்'], ['walking', 'वॉकिंग|वाकिंग|வாக்கிங்'],
  ['romanian', 'रोमानि|ரொ?ோ?மேனிய'], ['deadlift', 'डे[डट][- ]?लिफ्ट|டெ[டத]்[- ]?லிஃ?ப்ட்'], ['dead bug', 'डे[डट] ?बग|டெட் ?பக்'], ['bird dog', 'बर्ड ?ड[ॉाो]ग|பே?ர்ட் ?டாக்'],
  ['thrust', 'थ्रस्ट|த்ரஸ்ட்'], ['donkey', 'ड[ंॉा]?न?्?की(?= कि)|டா?ங்கி(?= கி)'], ['kick', 'किक|கிக்'], ['russian', 'रशि?्?यन|ரஷ்யன்|ரஷியன்'], ['twist', 'ट्विस्ट|ட்விஸ்ட்'],
  ['cobra', 'कोबरा|कोब्रा|भुजंगासन|கோப்ரா|புஜங்காசன'], ['surya namaskar', 'सूर्य ?नमस्कार|சூர்?ி?ய ?நமஸ்கார'], ['arm circles', 'आर्म सर्क|ஆர்ம் சர்க்'], ['lateral', 'लै?टरल|லே?ட்டரல்'],
  ['toe touches', 'टो ?टच|டோ ?டச்'], ['step ups', 'स्टेप[- ]?अप|ஸ்டெப்[- ]?அப்'], ['triceps dips', 'ट्रा[इय]सेप्?स? ?डिप|(?:ட்|டி)ரைசெப்ஸ்? ?டிப்'], ['triceps', 'ट्रा[इय]सेप|(?:ட்|டி)ரைசெப்'],
  ['stretch', 'स्ट्रे?च|ஸ்ட்ரெச்'], ['superman', 'सुपर ?मैन|சூப்பர் ?மேன்'], ['boat pose', 'बोट ?पो[जस]|नौकासन|போட் ?போஸ்|நவாசன'],
];
const MORE_WORDS = MORE.map(([english, words]) => [english, new RegExp(`(?<![\\p{L}\\p{M}])(?:${loose(words)})[\\p{L}\\p{M}]*`, 'gu')] as const);

/**
 * The same with the other moves too. "रोज" is also "every day", so it is a row only after a word that goes
 * with rows. Tamil says "squats and lunges" with an ending, and those stay two names.
 */
export function namesInEnglish(sentence: string): string {
  const own = loose(sentence).replace(/(?<!(?:ओवर|डंबल|डम्बल|केबल) )रोज(?![\p{L}\p{M}])/gu, '').replace(/ும்(?![\p{L}\p{M}])/gu, ' , ');
  return movesInEnglish(MORE_WORDS.reduce((text, [english, words]) => text.replace(words, ` ${english} `), own));
}
