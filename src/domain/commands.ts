import { inLatin } from './own-letters';
import { painIn } from './pain-denied';
import { painWords } from './pain-words';
import type { LanguageCode } from './types';

// The few words that work in a workout while the phone lies on the floor. Whatever else was said is dropped.

export const COMMANDS = ['done', 'next', 'rest_more', 'left', 'stop', 'hurts'] as const;
export type Command = (typeof COMMANDS)[number];

const PHRASES: Record<Command, [string, ...string[]]> = {
  done: ['done', 'i am done', 'im done', 'all done', 'i am all done', 'im all done', 'thats done', 'that is done', 'its done', 'it is done'],
  next: ['next'],
  rest_more: ['rest more', 'more rest'],
  left: ['how many left', 'how many are left', 'how many more'],
  stop: ['stop'],
  hurts: ['it hurts', 'that hurts', 'this hurts', 'something hurts', 'it is hurting', 'its hurting'],
};
/**
 * The same in the languages in which we know how the speech service writes them: checked with its own voice on 27
 * December. It writes English words in the letters of that language too, so those are here as well. The first one of each
 * is shown on the screen. [SPEAKER] marks what somebody who speaks the language every day must still read.
 */
const OWN_PHRASES = {
  // [SPEAKER]
  ta: {
    done: ['முடிஞ்சது', 'முடிஞ்சுது', 'முடிஞ்சுட்டேன்', 'முடித்துட்டேன்', 'முடிச்சுட்டேன்', 'முடிச்சிட்டேன்', 'முடிஞ்சிடுச்சு', 'முடிஞ்சிருச்சு', 'முடிச்சாச்சு', 'பண்ணியாச்சு', 'ஆச்சு', 'ஆயிடுச்சு', 'பண்ணிட்டேன்', 'செஞ்சுட்டேன்', 'டன்', 'டான்'],
    next: ['அடுத்தது', 'அடுத்து', 'நெக்ஸ்ட்'],
    rest_more: ['இன்னும் கொஞ்சம் ரெஸ்ட்', 'இன்னும் ரெஸ்ட்', 'ரெஸ்ட் மோர்', 'மோர் ரெஸ்ட்'],
    left: ['இன்னும் எத்தனை', 'எத்தனை இருக்கு', 'இன்னும் எத்தனை இருக்கு'],
    stop: ['நிறுத்து', 'நிறுத்துங்க', 'ஸ்டாப்'],
    hurts: ['வலிக்குது'],
  },
  // [SPEAKER]
  hi: {
    done: ['हो गया', 'हो गया है', 'हो गए', 'हो गये', 'हो गई', 'पूरा हो गया', 'कर लिया', 'कर लिया है', 'कर लिए', 'डन'],
    next: ['अगला', 'अगला वाला', 'नेक्स्ट'],
    rest_more: ['और आराम', 'थोड़ा और आराम', 'रेस्ट मोर', 'मोर रेस्ट'],
    left: ['कितने बाकी हैं', 'कितने बचे हैं', 'कितने बाकी', 'कितने बचे'],
    stop: ['बंद करो', 'स्टॉप'],
    hurts: ['दर्द हो रहा है'],
  },
} satisfies Partial<Record<LanguageCode, Record<Command, [string, ...string[]]>>>;
type OwnCode = keyof typeof OWN_PHRASES;
const hasPhrases = (code: LanguageCode): code is OwnCode => Object.hasOwn(OWN_PHRASES, code);

/** What to say for each command in the person's language. Null where the commands are only in English. */
export const ownCommands = (code: LanguageCode): string[] | null =>
  (hasPhrases(code) ? COMMANDS.map((command) => OWN_PHRASES[code][command][0]) : null);

/** The language to listen for, and the words to expect in it. */
export const listeningFor = (code: LanguageCode): { language: string; terms: string[] } => (hasPhrases(code)
  ? { language: `${code}-IN`, terms: [...ownCommands(code)!, ...KEYTERMS] } : { language: 'en-IN', terms: KEYTERMS });

export const normal = (text: string): string => text.normalize('NFC').toLowerCase().replace(/['\u2018\u2019]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const phrasesOf = (command: Command): string[] => [PHRASES, ...Object.values(OWN_PHRASES)].flatMap((phrases) => phrases[command].map(normal));

/**
 * Helps the speech service to expect these words. It writes everything in Latin letters, and without the Tamil and the
 * Hindi word here it once wrote "malikkuthu" for "valikkudhu", which no list knows.
 */
export const KEYTERMS: string[] = [...COMMANDS.map((command) => PHRASES[command][0]), 'hurts', 'pain', 'valikkudhu', 'dard'];

/** What somebody cries out, which nobody writes in a note. [SPEAKER] ஐயோ */
const CRY = /(?<!\p{L})(?:ouch|ow+|a[iy]+y?o+|ஐயோ|அய்யோ|ஐயையோ)(?!\p{L})/u;
const PART = '(?:neck|shoulder|elbow|wrist|back|hip|knee|ankle|chest|heart|head|foot|toe|finger|hamstring|calf|rib)s?';
/**
 * Said aloud in a workout, these ask too, although they are no pain in a note: feeling sick, a cry for help, or only the
 * place, as in "ah, my knee". A needless question does no harm.
 */
const ALARM = [
  /(?<![a-z])(?:(?:feel(?:ing|s)?|felt|im|i am|getting)(?: (?:a|bit|little|very|so|really|like|kind|of|to))* (?:sick|ill|nause[a-z]*|unwell|throw(?:ing)? up|puk(?:e|ing))|nausea|nauseous|heart attack)(?![a-z])/,
  /(?<![a-z])(?:not (?:feeling|feel) (?:(?:very|so|too) )?(?:well|good|ok|okay)|(?:i am|im) not (?:well|ok|okay|alright))(?![a-z])/,
  /^(?:(?:please|somebody|someone|oh|i need) )*help(?: (?:me|please|help|now))*$/,
  /(?<![a-z])(?:can ?not|cant|could not|couldnt) (?:move|feel|bend|straighten) my(?![a-z])/, /(?<![a-z])i (?:just )?slipped(?![a-z])/,
  new RegExp(`(?<![a-z])my (?:(?:left|right|lower|upper) )?${PART}(?: (?:is|feels|got))?(?: (?:a|bit|little|very|so|really))* (?:stiff|sore|tight|weird|strange|funny|locked|stuck)(?![a-z])`),
  new RegExp(`(?<![a-z])my (?:left|right) (?:legs?|arms?|hands?|thigh|${PART})(?![a-z]).{0,25}(?:weird|strange|funny|odd|jerk|twitch|pull)`),
  new RegExp(`^(?:(?:a+h*|u+h+|oh+|oo+h*|oof|ugh+|argh+|no|stop|please|amma|அ+|ஆ+|ஓ|அம்மா|अह|आह|ओह|उफ) )*my (?:(?:left|right|lower|upper) )?${PART}(?: my ${PART})*$`),
  // [SPEAKER] The same in Hindi and Tamil.
  /(?<!\p{L})(?:उल्टी|मितली|जी मिचल|जी मचल|घबरा|तबी?यत (?:[\p{L}\p{M}]+ )?(?:खराब|ठीक नही))/u, /^(?:(?:कोई|मुझे|प्लीज|please) )*(?:बचाओ|बचा लो|मदद)(?: (?:करो|करिए|please|बचाओ))*$/u,
  /^(?:(?:आह|अह|ओह|उफ|आ|अरे|हाय) )*मेर[ाीे] (?:घुटन|कमर|पीठ|गर्दन|कंध|टखन|कलाई|पैर|सिर|सीन|छाती)[\p{L}\p{M}]*$/u,
  /(?<!\p{L})(?:வாந்தி|குமட்ட|உடம்பு (?:சரியில்ல|முடியல))/u, /^(?:கா?(?:ப்)?பாத்து|காப்பாற்று|உதவி)[\p{L}\p{M}]*(?: (?:பண்ணுங்க|செய்யுங்க|please))*$/u,
  /^(?:(?:அ+|ஆ+|ஓ|அம்மா) )*என் (?:முட்டி|முழங்கால|முதுகு|கழுத்து|தோள்|இடுப்பு|கணுக்கால|மணிக்கட்டு|கால்|கை|தலை|நெஞ்சு)[\p{L}\p{M}]*$/u,
  /^(?:मुझे )?(?:चोट )?लग (?:गई|गयी)(?: मुझे| है)*$/u, /(?<!\p{L})(?:அடி ?பட்டு|நோவு)/u,
  /(?<![a-z])(?:ulti|vaan?dh?i|kumatt|bachao|kaap?paath?)[a-z]*/,
].map((pattern) => new RegExp(pattern.source.normalize('NFC'), pattern.flags));
/** Only when it is all that was said. "It does not hurt there, but here" still asks. */
const DENIAL = /^(?:no |(?:it|that|this) (?:does not|doesnt|did not|didnt|never) |nothing )(?:pain|hurts?)(?: (?:at all|any ?more|now))?$/;

/** "Please stop", "stop it" and the like. Never "do not stop". [SPEAKER] */
const STOP = `(?:${[...PHRASES.stop, ...OWN_PHRASES.ta.stop, ...OWN_PHRASES.hi.stop, 'நிறுத்துங்கள்', 'நிறுத்திடு', 'நிறுத்திடுங்க', 'रुक जाओ', 'रुक जाइए', 'बस करो', 'बंद कर दो'].join('|')})`;
const PLEASE = 'please|தயவு செய்து|कृपया';
const STOPS = new RegExp(`^(?:(?:${PLEASE}|oh|ok|okay|no|hey|wait|now) )*${STOP}(?: (?:${PLEASE}|it|this|that|now|here|the workout|everything|${STOP}))*$`.normalize('NFC'));

/**
 * Small words around a command that change nothing: "okay, done", "yes, next please", "2 done". Every other word does,
 * such as a "not", so that only these are left out. [SPEAKER]
 */
const FILLERS = new Set(['ok', 'okay', 'yes', 'yeah', 'yep', 'maya', 'maaya', 'please', 'now', 'and', 'so', 'alright', 'all', 'right', 'just', 'hey', 'reps', 'both', 'one', 'two', 'three', 'for', 'today',
  'माया', 'हाँ', 'हां', 'हा', 'जी', 'ओके', 'अब', 'ठीक', 'प्लीज़', 'दो', 'तीन', 'आज', 'के', 'लिए', 'चलो', 'ज़रा', 'थोड़ा', 'बस', 'दोनों', 'நான்', 'கொஞ்சம்', 'மாயா', 'மாய', 'சரி', 'ஆமா', 'ஆமாம்', 'ஓகே', 'இப்போ', 'ப்ளீஸ்', 'ரெண்டு', 'மூணு', 'இன்னைக்கு'].map(normal));
const isFiller = (word: string) => FILLERS.has(word) || /^\d{1,2}$/.test(word);
/** What was said, and the same without small words at its ends, the longest first. */
export function withoutFillers(said: string): string[] {
  const words = said.split(' ');
  const [first, last] = [words.findIndex((word) => !isFiller(word)), words.findLastIndex((word) => !isFiller(word))];
  if (first < 0) return [said];
  const all = [];
  for (let from = 0; from <= first; from++) for (let to = words.length; to > last; to--) all.push(words.slice(from, to).join(' '));
  return all.toSorted((a, b) => b.length - a.length);
}
export const isQuestion = (transcript: string): boolean => /\?\s*$/.test(transcript);

/** People say these again and again until something happens. */
const URGENT: readonly Command[] = ['stop', 'hurts'];

const AROUND: readonly Command[] = ['done', 'next', 'rest_more', 'left'];
/** "No pain", in three languages, and nothing that takes it back. */
export const isDenied = (transcript: string): boolean => painWords(transcript) !== null && painIn(transcript) === 'none';

/**
 * The command, only when it is all that was said: "I am not done" and "do not stop" are none. Pain is different. Any
 * word for it counts, in every language of the pain list: a needless question does no harm, and a missed report can.
 */
export function commandIn(transcript: string): Command | null {
  const said = normal(transcript);
  const isOnly = (phrase: string, command: Command) =>
    said === phrase || (URGENT.includes(command) && new RegExp(`^${phrase}(?: ${phrase})+$`).test(said));
  const exact = COMMANDS.find((command) => phrasesOf(command).some((phrase) => isOnly(phrase, command)));
  // "Done?" asks, and tells nothing.
  const canBe = (command: Command) => !isQuestion(transcript) || (command !== 'done' && command !== 'next');
  if (exact && canBe(exact)) return exact;
  const latin = inLatin(said);
  if (STOPS.test(latin)) return 'stop';
  if (!DENIAL.test(said) && (CRY.test(latin) || ALARM.some((one) => one.test(latin)) || (painWords(transcript) && !isDenied(transcript)))) return 'hurts';
  const bare = withoutFillers(said);
  return AROUND.find((command) => canBe(command) && phrasesOf(command).some((phrase) => bare.includes(phrase))) ?? null;
}

/**
 * A piece of speech: 16-bit sound with one channel, which is what the speech service reads best. Whoever tells that
 * something hurts can need more than `short` seconds. An answer or a command does not, so from a longer one only pain and "stop" count.
 */
export const PIECE = { rate: 16_000, seconds: 10, short: 4 };
const HEADER = 44;
/** The size of the longest piece. */
export const pieceBytes = (seconds: number): number => HEADER + PIECE.rate * seconds * 2;
export const PIECE_BYTES = pieceBytes(PIECE.seconds);
export const isLong = (piece: Uint8Array): boolean => piece.length > pieceBytes(PIECE.short);

export function toWav(samples: Float32Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(HEADER + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => [...value].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, PIECE.rate, true);
  view.setUint32(28, PIECE.rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => view.setInt16(HEADER + i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32_767), true));
  return bytes;
}

/** Only sound that `toWav` made. The length costs money, so nothing else may claim to be short. */
export function isPiece(bytes: Uint8Array, seconds = PIECE.seconds): boolean {
  if (bytes.length <= HEADER || bytes.length > pieceBytes(seconds) || bytes.length % 2 !== 0) return false;
  const ours = toWav(new Float32Array((bytes.length - HEADER) / 2));
  return bytes.subarray(0, HEADER).every((byte, i) => byte === ours[i]);
}
