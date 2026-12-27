import type { FaultCode, LanguageCode } from '@/domain/types';
import { EXERCISES } from './exercises';
import { FAULT_ORDER, FAULTS } from './faults';
import { spokenName } from './names';
import type { HowTo } from './types';
import hi from './own/hi.json';
import kn from './own/kn.json';
import ml from './own/ml.json';
import ta from './own/ta.json';
import te from './own/te.json';

// How to do a move, in the language of the person. `pnpm translate:moves` writes the files in ./own. The English text
// is the key, so a text that changes here has no translation until the script ran again, and is shown in English.
// Pain and emergency texts are not in this list, and must not be before a speaker has checked them.

export interface OwnTexts {
  /** A speaker has read every text. The script sets it back to false when it writes a new one. */
  isChecked: boolean;
  texts: Record<string, string>;
}
export const OWN = { ta, hi, te, kn, ml } satisfies Partial<Record<LanguageCode, OwnTexts>>;
export type OwnLanguage = keyof typeof OWN;
export const OWN_LANGUAGES = Object.keys(OWN) as OwnLanguage[];
export const hasOwn = (code: LanguageCode): code is OwnLanguage => Object.hasOwn(OWN, code);

/** These have no prepared texts. The app asks Sarvam Translate for them during a workout, when the person wants them. */
export const LIVE_LANGUAGES = ['bn', 'mr', 'gu', 'pa', 'or', 'as'] as const satisfies readonly LanguageCode[];
export type LiveLanguage = (typeof LIVE_LANGUAGES)[number];
export const isLive = (code: LanguageCode): code is LiveLanguage => (LIVE_LANGUAGES as readonly LanguageCode[]).includes(code);
type Translated = OwnLanguage | LiveLanguage;

/** Stand for "how many" and "of how many" in the texts that are translated. 1 is its own text, because words change with it. */
const [MANY, TOTAL] = [7, 12];

/** The texts that belong together, so that the translator sees a whole move at once. Never two mistakes: they mix. */
export const TEXTS: readonly (readonly string[])[] = [
  // Also as it is done in a variant or with a band. A line can be in several of these, so its plain source must fit them all.
  ...EXERCISES.flatMap((move) => [move, ...Object.values(move.byVariant ?? {}), ...(move.withBand ? [move.withBand] : [])]).map(({ steps, cue }) => [...steps, cue]),
  ...FAULT_ORDER.map((code) => [FAULTS[code].point(MANY, TOTAL), FAULTS[code].point(1, TOTAL), FAULTS[code].cue]),
];

/** All of them, or null, so that a move is never half in one language and half in the other. */
function lookUp({ texts }: OwnTexts, english: readonly string[]): string[] | null {
  const own = english.flatMap((text) => texts[text] ?? []);
  return own.length === english.length ? own : null;
}

export function ownMove({ steps, cue }: HowTo, language: OwnTexts): { steps: string[]; cue: string } | null {
  const own = lookUp(language, [...steps, cue]);
  return own ? { steps: own.slice(0, -1), cue: own.at(-1)! } : null;
}

export function ownFault(code: FaultCode, faulty: number, total: number, language: OwnTexts): { point: string; cue: string } | null {
  const { point, cue } = FAULTS[code];
  const own = lookUp(language, [point(faulty === 1 ? 1 : MANY, TOTAL), cue]);
  return own && { point: own[0]!.replace(/\d+/g, (number) => String(Number(number) === TOTAL ? total : faulty)), cue: own[1]! };
}

const NAMES = new RegExp(`\\b(${EXERCISES.map(({ id }) => spokenName(id)).join('|')})\\b`, 'g');
export const namesIn = (text: string): string[] => text.match(NAMES) ?? [];
/** The names of moves stay in English, so the translator gets a mark in their place. */
export const hideNames = (text: string): string => {
  let count = 0;
  return text.replace(NAMES, () => `[M${++count}]`);
};
export const showNames = (own: string, english: string): string => {
  const names = namesIn(english);
  return own.replace(/\[M(\d+)\]/g, (mark, number) => names[Number(number) - 1] ?? mark);
};

const LETTERS: Record<Translated, RegExp> = {
  ta: /\p{Script=Tamil}/u, hi: /\p{Script=Devanagari}/u, te: /\p{Script=Telugu}/u, kn: /\p{Script=Kannada}/u, ml: /\p{Script=Malayalam}/u,
  bn: /\p{Script=Bengali}/u, as: /\p{Script=Bengali}/u, mr: /\p{Script=Devanagari}/u, gu: /\p{Script=Gujarati}/u, pa: /\p{Script=Gurmukhi}/u, or: /\p{Script=Oriya}/u,
};
/** The "you" and the orders for a child or a close friend, which the translator uses now and then. करें and रखें are polite. खींचे is खींचें without its mark. */
const TOO_CLOSE: Partial<Record<Translated, RegExp>> = {
  ta: /(?<!\p{L})(உன்|உன்னுடைய|நீ|போ)(?![\p{L}\p{M}])/u,
  hi: new RegExp(`(?<![\\p{L}\\p{M}])(तू|तुम|तेर[ेाी]|तुम्हार[ेाी]|[\\p{L}\\p{M}]*ाओ|${['रखो', 'करो', 'बैठो', 'मोड़ो', 'देखो', 'पकड़ो', 'झुको', 'खींचो', 'रहो', 'लेटो', 'रुको', 'खींचे'].join('|')}|दो(?=[।.\\s]*$))(?![\\p{L}\\p{M}])`.normalize('NFC'), 'u'),
  te: /(?<!\p{L})(చాపు|తిప్పు|వెళ్ళు|వెళ్లు|ఉంచు|వంచు|ఎత్తు)[.\s]*$/u,
};
/** The joints in each language. A knee that becomes an elbow is the mistake that can hurt somebody. */
const JOINTS: [RegExp, Record<Translated, RegExp>][] = [
  // ബുദ്ധിമുട്ട് is "strain", and has the letters of the knee in it.
  [/knee/i, { ta: /முழங்கால|மூட்டு/, hi: /घुटन/, te: /మోకా/, kn: /ಮೊಣಕಾಲ|ಮಂಡಿ/, ml: /(?<!കൈ|ബുദ്ധി)മുട്ട/, bn: /হাঁটু/, mr: /गुडघ/, gu: /ઘૂંટણ|ઘુંટણ|ઢીંચણ/, pa: /ਗੋਡ/, or: /ଆଣ୍ଠ/, as: /আঁঠু/ }],
  [/elbow/i, { ta: /முழங்கை/, hi: /कोहनि|कोहनी/, te: /మోచే/, kn: /ಮೊಣಕೈ/, ml: /കൈമുട്ട/, bn: /কনুই/, mr: /कोपर/, gu: /કોણી/, pa: /ਕੂਹਣ/, or: /କହୁଣି/, as: /কিলাকুটি/ }],
  [/shoulder/i, { ta: /தோள்/, hi: /कंध/, te: /భుజ/, kn: /ಭುಜ|ಹೆಗಲ/, ml: /തോൾ|തോള|ചുമൽ|ചുമല/, bn: /কাঁধ/, mr: /खांद/, gu: /ખભ/, pa: /ਮੋਢ/, or: /କାନ୍ଧ/, as: /কান্ধ/ }],
  [/ankle/i, { ta: /கணுக்கால/, hi: /टखन/, te: /చీలమండ/, kn: /ಕಣಕಾಲ|ಪಾದದ ಕೀಲ/, ml: /കണങ്കാ/, bn: /গোড়ালি|গোড়ালি/, mr: /घोट/, gu: /ઘૂંટી/, pa: /ਗਿੱਟ/, or: /ଗୋଇଠି|ବଳାଗଣ୍ଠି/, as: /সৰুগাঁঠি|গোৰোহা/ }],
  [/wrist/i, { ta: /மணிக்கட்டு/, hi: /कला[ईइ]/, te: /మణికట్టు/, kn: /ಮಣಿಕಟ್ಟ/, ml: /കൈത്തണ്ട|മണിബന്ധ/, bn: /কব্জি|কবজি/, mr: /मनगट/, gu: /કાંડ/, pa: /ਗੁੱਟ/, or: /କଚଟି|ମଣିବନ୍ଧ/, as: /মণিবন্ধ|কব্জি/ }],
  [/chest/i, { ta: /மார்ப/, hi: /छाती/, te: /ఛాతీ|ఛాతి/, kn: /ಎದೆ/, ml: /നെഞ്ച/, bn: /বুক/, mr: /छाती/, gu: /છાતી/, pa: /ਛਾਤੀ/, or: /ଛାତି/, as: /বুকু/ }],
];
/** Hindi and Telugu have a word for the hips and one for the waist. Bending at the waist is what hurts a back. */
const HIPS: Partial<Record<Translated, RegExp>> = { hi: /कूल्ह|नितंब/, te: /తుంటి|తుంట|పిరుదు/ };
const numbersIn = (text: string) => (text.match(/\d+/g) ?? []).sort().join();

/** What a program can see to be wrong with a translation of this English, or null. It cannot see whether it reads well. */
export function problemWith(given: string, english: string, code: Translated): string | null {
  const own = given.normalize('NFC');
  if (!own.trim() || /[\r\n]/.test(own)) return 'empty or more than one line';
  if (numbersIn(own) !== numbersIn(english)) return 'other numbers';
  if (namesIn(own).sort().join() !== namesIn(english).sort().join()) return 'other move names';
  if (/\p{Script=Latin}|[[\]{}<>]/u.test(own.replace(NAMES, ''))) return 'English or a mark left in it';
  // Every letter has to be from the script of the language.
  const letters = own.replace(NAMES, '').match(/\p{L}/gu) ?? [];
  if (letters.length === 0 || letters.some((letter) => !LETTERS[code].test(letter))) return 'another script';
  // The verb is last in all these languages, so a name there has lost its place.
  if (namesIn(own).some((name) => own.endsWith(name))) return 'a move name at the end';
  const times = (joint: RegExp, text: string) => text.match(new RegExp(joint, `${joint.flags}g`))?.length ?? 0;
  // Named more often is wrong too: "on the calf, not on the knee" became "on the knee, not on the knee".
  if (JOINTS.some(([joint, words]) => {
    const [ours, theirs] = [times(joint, english), times(words[code], own)];
    return theirs > ours || (ours > 0 && theirs === 0);
  })) return 'other joints';
  if (/\bhips?\b/i.test(english) && HIPS[code]?.test(own) === false) return 'no hips';
  if (own.length > english.length * 3) return 'much longer';
  if (TOO_CLOSE[code]?.test(own)) return 'too close a "you"';
  return null;
}
