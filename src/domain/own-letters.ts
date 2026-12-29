/**
 * For somebody who trains in Tamil or Hindi, the speech service writes English words in the letters of that language:
 * "my back is sore" comes as "மை பேக் இஸ் சோர்". Here such words go back to English, so that one list of words is enough.
 * The spellings marked with * were heard from the service on 29 December. [SPEAKER] The others follow the same sounds.
 * Words that also mean something in Tamil or Hindi need the English word before them: நீ is "you", and நம் is "our".
 */
const WORDS: [latin: string, own: string][] = [
  ['my knee is', '(?:மை|माय) (?:நீஸ்|नीज)'],   // * my knee's
  ['my knee', '(?:மை|माय) (?:நீ|नी)'],   // *
  ['my ankle', '(?:மை|माय) (?:அங்கிள்|ஆங்கிள்|अंकल|एंकल)'],   // *
  ['is numb', '(?:இஸ்|इज) (?:நம்|नम)'], ['in my', '(?:இன்|इन) (?:மை|माय)(?= )'],   // *
  ['my', 'மை|माय'], ['is', 'இஸ்|इज'], ['are', 'ஆர்|आर'], ['me', 'மீ'], ['help me', 'हेल्प मी'], ['killing me', 'किलिंग मी'], ['it', 'இட்|इट'],   // *
  ['back', 'பேக்|बैक'], ['neck', 'நெக்|नेक'], ['shoulder', 'ஷோல்டர்|शोल्डर'], ['elbow', 'எல்போ|एल्बो'], ['wrist', 'ரிஸ்ட்|रिस्ट'], ['hip', 'ஹிப்|हिप'],
  ['chest', 'செஸ்ட்|चेस्ट'], ['leg', 'லெக்|लेग'], ['legs', 'லெக்ஸ்|लेग्स'], ['hand', 'ஹேண்ட்|हैंड'],
  ['sore', 'சோர்|सोर'], ['aches', 'ஏக்ஸ்|एक्स'], ['aching', 'ஏக்கிங்|एकिंग'], ['stinging', 'ஸ்டிங்கிங்|स्टिंगिंग'], ['killing', 'கில்லிங்|किलिंग'], ['burning', 'பர்னிங்|बर्निंग'],   // *
  ['something', 'சம்திங்|समथिंग'], ['popped', 'பாப்ட்|पॉप्ड'], ['twisted', 'ட்விஸ்டட்|ट्विस्टेड'], ['cramp', 'க்ராம்ப்|கிராம்ப்|क्रैंप|क्रैम्प'],   // *
  ['feel', 'ஃபீல்|பீல்|फील'], ['feeling', 'ஃபீலிங்|फीलिंग'], ['sick', 'சிக்|सिक'], ['help', 'ஹெல்ப்|हेल्प'], ['please', 'ப்ளீஸ்|பிளீஸ்|प्लीज'], ['stop', 'ஸ்டாப்|स्टॉप'],   // *
  ['can not', 'கேன் நாட்|கேனாட்|कैन नॉट|कैनॉट'], ['breathe', 'பிரீத்|ப்ரீத்|ब्रीद'],   // *
  ['pain', 'பெயின்|பெய்ன்|पेन'], ['hurts', 'ஹர்ட்ஸ்|हर्ट्स'], ['hurt', 'ஹர்ட்|हर्ट'], ['hurting', 'ஹர்ட்டிங்|हर्टिंग'], ['dizzy', 'டிஸ்ஸி|டிஸி|डिजी'], ['faint', 'ஃபேன்ட்|ஃபெயின்ட்|फेंट'], ['stiff', 'ஸ்டிஃப்|स्टिफ'],
  ['ouch', 'அவுச்|ஆவுச்|ஔச்|औच|आउच'],
];
/** Hindi puts a dot under some letters, or leaves it out. */
const PATTERNS = WORDS.map(([latin, own]) =>
  [latin, new RegExp(`(?<![\\p{L}\\p{M}])(?:${own.normalize('NFC').replace(/ज/g, 'ज\u093c?')})(?![\\p{L}\\p{M}])`, 'gu')] as const);

export const inLatin = (text: string): string =>
  (/[\u0900-\u097f\u0b80-\u0bff]/.test(text) ? PATTERNS.reduce((now, [latin, own]) => now.replace(own, latin), text.normalize('NFC')) : text);
