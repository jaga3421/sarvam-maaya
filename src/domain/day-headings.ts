// The headings of the days in a plan on paper, in the languages of the app. Only used to notice that one is missing.

const DAYS: [name: string, words: string[]][] = [
  ['Monday', ['सोम', 'திங்க', 'సోమ', 'ಸೋಮ', 'തിങ്ക', 'সোম', 'સોમ', 'ਸੋਮ', 'ସୋମ']],
  ['Tuesday', ['मंगल', 'செவ்வா', 'మంగళ', 'ಮಂಗಳ', 'ചൊവ്വ', 'মঙ্গল', 'મંગળ', 'ਮੰਗਲ', 'ମଙ୍ଗଳ']],
  ['Wednesday', ['बुध', 'புதன்', 'బుధ', 'ಬುಧ', 'ബുധ', 'বুধ', 'બુધ', 'ਬੁੱਧ', 'ବୁଧ']],
  ['Thursday', ['गुरु', 'गुरू', 'बृहस्पति', 'வியாழ', 'గురు', 'ಗುರು', 'വ്യാഴ', 'বৃহস্পতি', 'ગુરુ', 'ਵੀਰ', 'ଗୁରୁ']],
  ['Friday', ['शुक्र', 'வெள்ளி', 'శుక్ర', 'ಶುಕ್ರ', 'വെള്ളി', 'শুক্র', 'শুকু', 'શુક્ર', 'ਸ਼ੁੱਕਰ', 'ଶୁକ୍ର']],
  ['Saturday', ['शनि', 'சனி', 'శని', 'ಶನಿ', 'ശനി', 'শনি', 'શનિ', 'ਸ਼ਨੀ', 'ਸ਼ਨਿ', 'ଶନି']],
  ['Sunday', ['रवि', 'इतवार', 'ஞாயி', 'ఆది', 'ಭಾನು', 'ರವಿ', 'ഞായ', 'রবি', 'দেও', 'રવિ', 'ਐਤ', 'ରବି']],
];
const ENGLISH = /(?<!\p{L})(mon|tue|wed|thu|fri|sat|sun)(?:day|s|sday|nesday|r|rs|rsday|urday)?(?!\p{L}|\s+salut)/u;
const NUMBERED = /(?:day|நாள்|दिन|दिवस|రోజు|ದಿನ|ദിവസം|দিন|દિવસ|ਦਿਨ|ଦିନ)\s*[-.:#]?\s*\d{1,2}(?!\d)/u;
const REST = /(?<!\p{L})(?:rest|off|holiday|recovery)(?!\p{L})|ஓய்வு|विश्रा|आराम|విశ్రాంతి|ವಿಶ್ರಾಂತಿ|വിശ്രമ|বিশ্রাম|বিশ্ৰাম|આરામ|ਆਰਾਮ|ବିଶ୍ରାମ/u;

/** Takes text in small letters with the digits 0 to 9. */
export function weekdayIn(text: string): string | null {
  const word = ENGLISH.exec(text)?.[1];
  const day = DAYS.find(([name, words]) => name.slice(0, 3).toLowerCase() === word || words.some((one) => text.includes(one.normalize('NFC'))));
  return day?.[0] ?? null;
}

/** The 3 of "Day 3", of "நாள் 3", and of "3" alone. */
export function numberIn(text: string): number | null {
  const found = /day\s*[-.:#]?\s*(\d{1,2})(?!\d)/.exec(text) ?? /^[^a-z\d]*(\d{1,2})[^a-z\d]*$/.exec(text);
  return found ? Number(found[1]) : null;
}

/**
 * Cuts a text at each day in it, for a list of headings without anything between them. A name twice in a row is one day,
 * as in "திங்கள் Monday", and so are a number and a name, as in "Day 1 Monday".
 */
export function cutAtDays(text: string): string[] {
  const names = DAYS.flatMap(([, words]) => words.map((one) => one.normalize('NFC')));
  const starts = (pattern: RegExp) => [...text.matchAll(new RegExp(pattern, 'gu'))].map(({ index }) => index);
  const named = starts(new RegExp(`${ENGLISH.source}|${names.join('|')}`, 'u'));
  const cuts = named.length > 0 ? named : starts(NUMBERED);
  const pieces = cuts.map((start, i) => text.slice(i === 0 ? 0 : start, cuts[i + 1]));
  const dayOf = (piece: string) => weekdayIn(piece) ?? numberIn(piece);
  return pieces.length === 0 ? [text] : pieces.filter((piece, i) => i === 0 || dayOf(piece) !== dayOf(pieces[i - 1]!));
}

export const isRest = (text: string): boolean => REST.test(text);
