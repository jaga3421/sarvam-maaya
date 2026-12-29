import { PIECE } from "@/domain/commands";

/** How loud speech is, compared with the sound of the room, and at least. [TUNE] */
const LOUD = { start: 3, stay: 2, least: 0.01 };
/** Milliseconds: speech starts after `begin` of loud sound, and gets `before` in front. */
const TIMES = { begin: 60, before: 240, least: 160 };
/** The room gets louder in our eyes only slowly, and quieter at once. */
const RISE_PER_SECOND = 1.15;

const meanLevel = (block: Float32Array) => Math.sqrt(block.reduce((sum, one) => sum + one * one, 0) / block.length);

/** To the lower rate of a piece. Each new sample is the mean of the old ones it stands for. */
export function lowerRate(blocks: readonly Float32Array[], rate: number): Float32Array {
  const all = new Float32Array(blocks.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const block of blocks) {
    all.set(block, at);
    at += block.length;
  }
  const step = rate / PIECE.rate;
  return Float32Array.from({ length: Math.floor(all.length / step) }, (_, i) => {
    const part = all.subarray(Math.floor(i * step), Math.max(Math.floor(i * step) + 1, Math.floor((i + 1) * step)));
    return part.reduce((sum, one) => sum + one, 0) / part.length;
  });
}

export interface PieceLimits {
  /** The longest piece. */
  seconds: number;
  /** So much quiet ends a piece. */
  endMs: number;
  /** What is longer is cut and sent, up to so many pieces. The rest is dropped until it is quiet. */
  most: number;
}
/** Two pieces are 20 seconds. Whoever is hurt has said it by then, and music or a television costs no more than that. [TUNE] */
export const COMMANDS: PieceLimits = { seconds: PIECE.seconds, endMs: 500, most: 2 };
export const TALK: PieceLimits = { seconds: 12, endMs: 700, most: Infinity };

/** Where to cut long speech: the quietest moment of its last third, so that a word is rarely cut in two. */
function quietest(blocks: readonly Float32Array[]): number {
  const from = Math.floor((blocks.length * 2) / 3);
  const levels = blocks.slice(from).map(meanLevel);
  return Math.max(1, from + levels.indexOf(Math.min(...levels)));
}

/**
 * Cuts pieces of speech out of the sound of a microphone. While we listen for commands, whatever goes on for more than
 * 20 seconds, such as music, is dropped from then on and does not leave the phone. `finish` gives the speech that has
 * not ended yet.
 */
export function cutPieces(
  rate: number, onPiece: (samples: Float32Array) => void, onStart: () => void = () => {}, { seconds, endMs, most }: PieceLimits = COMMANDS,
): ((block: Float32Array) => void) & { finish: () => void } {
  let room: number | null = null;
  let kept: Float32Array[] = [];
  let [isSpeech, isTooLong] = [false, false];
  let [loud, quiet, heard] = [0, 0, 0];
  let levels = { sum: 0, count: 0 };
  /** Pieces of this speech that are out already. */
  let parts = 0;

  const add = (block: Float32Array) => {
    const ms = (block.length / rate) * 1000;
    const level = meanLevel(block);
    room = Math.min(level, (room ?? level) * RISE_PER_SECOND ** (ms / 1000));
    const isLoud = level > Math.max(LOUD.least, room * (isSpeech ? LOUD.stay : LOUD.start));
    kept.push(block);

    if (!isSpeech) {
      loud = isLoud ? loud + ms : 0;
      while (kept.length * ms > TIMES.before + loud) kept.shift();
      if (loud < TIMES.begin) return;
      [isSpeech, isTooLong, quiet, heard] = [true, false, 0, loud];
      levels = { sum: 0, count: 0 };
      parts = 0;
      onStart();
      return;
    }
    levels.sum += level;
    levels.count++;
    quiet = isLoud ? 0 : quiet + ms;
    heard += isLoud ? ms : 0;
    if (parts < most && kept.length * ms > seconds * 1000) {
      parts++;
      const part = kept.splice(0, quietest(kept));
      if (heard >= TIMES.least) onPiece(lowerRate(part, rate));
      // The rest has to be speech of its own, or the quiet after a long sentence would go out as one more piece.
      const loudest = Math.max(LOUD.least, room * LOUD.stay);
      heard = kept.filter((one) => meanLevel(one) > loudest).length * ms;
    }
    if (parts >= most && !isTooLong) {
      isTooLong = true;
      kept = [];
      // This is how loud the room is now, so that a word over music can still stand out.
      room = levels.sum / levels.count;
      levels = { sum: 0, count: 0 };
    }
    if (quiet < endMs) return;
    if (!isTooLong && heard >= TIMES.least) onPiece(lowerRate(kept, rate));
    [isSpeech, loud, kept] = [false, 0, []];
  };
  const finish = () => {
    if (isSpeech && !isTooLong && heard >= TIMES.least) onPiece(lowerRate(kept, rate));
    [isSpeech, loud, kept] = [false, 0, []];
  };
  return Object.assign(add, { finish });
}
