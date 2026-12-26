import { painWords } from './pain-words';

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
  const said = transcript.normalize('NFC').toLowerCase().replace(/['\u2018\u2019]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  const isOnly = (phrase: string, command: Command) =>
    said === phrase || (URGENT.includes(command) && new RegExp(`^${phrase}(?: ${phrase})+$`).test(said));
  const exact = COMMANDS.find((command) => PHRASES[command].some((phrase) => isOnly(phrase, command)));
  if (exact) return exact;
  return !DENIAL.test(said) && (CRY.test(said) || painWords(transcript)) ? 'hurts' : null;
}

/** A piece of speech: 16-bit sound with one channel, which is what the speech service reads best. */
export const PIECE = { rate: 16_000, seconds: 4 };
const HEADER = 44;
export const PIECE_BYTES = HEADER + PIECE.rate * PIECE.seconds * 2;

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
export function isPiece(bytes: Uint8Array): boolean {
  if (bytes.length <= HEADER || bytes.length > PIECE_BYTES || bytes.length % 2 !== 0) return false;
  const ours = toWav(new Float32Array((bytes.length - HEADER) / 2));
  return bytes.subarray(0, HEADER).every((byte, i) => byte === ours[i]);
}
