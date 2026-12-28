import { painWords } from './pain-words';
import type { LanguageCode } from './types';

// The few words that work in a workout while the phone lies on the floor. Whatever else was said is dropped.

export const COMMANDS = ['done', 'next', 'rest_more', 'left', 'stop', 'hurts'] as const;
export type Command = (typeof COMMANDS)[number];

const PHRASES: Record<Command, [string, ...string[]]> = {
  done: ['done', 'i am done', 'im done', 'all done'],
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
    done: ['முடிஞ்சது', 'முடிஞ்சுது', 'முடிஞ்சுட்டேன்', 'முடித்துட்டேன்', 'முடிச்சுட்டேன்', 'முடிச்சிட்டேன்', 'டன்', 'டான்'],
    next: ['அடுத்தது', 'அடுத்து', 'நெக்ஸ்ட்'],
    rest_more: ['இன்னும் கொஞ்சம் ரெஸ்ட்', 'இன்னும் ரெஸ்ட்', 'ரெஸ்ட் மோர்', 'மோர் ரெஸ்ட்'],
    left: ['இன்னும் எத்தனை', 'எத்தனை இருக்கு', 'இன்னும் எத்தனை இருக்கு'],
    stop: ['நிறுத்து', 'நிறுத்துங்க', 'ஸ்டாப்'],
    hurts: ['வலிக்குது'],
  },
  // [SPEAKER]
  hi: {
    done: ['हो गया', 'हो गया है', 'डन'],
    next: ['अगला', 'नेक्स्ट'],
    rest_more: ['और आराम', 'थोड़ा और आराम', 'रेस्ट मोर', 'मोर रेस्ट'],
    left: ['कितने बाकी हैं', 'कितने बचे हैं', 'कितने बाकी', 'कितने बचे'],
    stop: ['रुको', 'बंद करो', 'स्टॉप'],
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

const normal = (text: string): string => text.normalize('NFC').toLowerCase().replace(/['\u2018\u2019]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const phrasesOf = (command: Command): string[] => [PHRASES, ...Object.values(OWN_PHRASES)].flatMap((phrases) => phrases[command].map(normal));

/**
 * Helps the speech service to expect these words. It writes everything in Latin letters, and without the Tamil and the
 * Hindi word here it once wrote "malikkuthu" for "valikkudhu", which no list knows.
 */
export const KEYTERMS: string[] = [...COMMANDS.map((command) => PHRASES[command][0]), 'hurts', 'pain', 'valikkudhu', 'dard'];

/** What somebody cries out, which nobody writes in a note. */
const CRY = /(?<!\p{L})(?:ouch|ow+)(?!\p{L})/u;
/** Only when it is all that was said. "It does not hurt there, but here" still asks. */
const DENIAL = /^(?:no |(?:it|that|this) (?:does not|doesnt|did not|didnt|never) |nothing )(?:pain|hurts?)(?: (?:at all|any ?more|now))?$/;

/** People say these again and again until something happens. */
const URGENT: readonly Command[] = ['stop', 'hurts'];

/**
 * The command, only when it is all that was said: "I am not done" and "do not stop" are none. Pain is different. Any
 * word for it counts, in every language of the pain list: a needless question does no harm, and a missed report can.
 */
export function commandIn(transcript: string): Command | null {
  const said = normal(transcript);
  const isOnly = (phrase: string, command: Command) =>
    said === phrase || (URGENT.includes(command) && new RegExp(`^${phrase}(?: ${phrase})+$`).test(said));
  const exact = COMMANDS.find((command) => phrasesOf(command).some((phrase) => isOnly(phrase, command)));
  if (exact) return exact;
  return !DENIAL.test(said) && (CRY.test(said) || painWords(transcript)) ? 'hurts' : null;
}

/** A piece of speech: 16-bit sound with one channel, which is what the speech service reads best. */
export const PIECE = { rate: 16_000, seconds: 4 };
const HEADER = 44;
/** The size of the longest piece. */
export const pieceBytes = (seconds: number): number => HEADER + PIECE.rate * seconds * 2;
export const PIECE_BYTES = pieceBytes(PIECE.seconds);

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
