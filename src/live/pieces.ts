import { PIECE } from "@/domain/commands";

/** How loud speech is, compared with the sound of the room, and at least. [TUNE] */
const LOUD = { start: 3, stay: 2, least: 0.01 };
/** Milliseconds: speech starts after `begin` of loud sound, ends after `end` of quiet, and gets `before` in front. */
const TIMES = { begin: 60, end: 500, before: 240, least: 160 };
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

/**
 * Cuts short pieces of speech out of the sound of a microphone. Whatever goes on for more than 4 seconds, such as
 * music or a talk, is no command: it is dropped here and never leaves the phone.
 */
export function cutPieces(rate: number, onPiece: (samples: Float32Array) => void, onStart: () => void = () => {}): (block: Float32Array) => void {
  let room: number | null = null;
  let kept: Float32Array[] = [];
  let [isSpeech, isTooLong] = [false, false];
  let [loud, quiet, heard] = [0, 0, 0];
  let levels = { sum: 0, count: 0 };

  return (block) => {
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
      onStart();
      return;
    }
    levels.sum += level;
    levels.count++;
    quiet = isLoud ? 0 : quiet + ms;
    heard += isLoud ? ms : 0;
    if (kept.length * ms > PIECE.seconds * 1000) {
      isTooLong = true;
      kept = [];
      // This is how loud the room is now, so that a word over music can still stand out.
      room = levels.sum / levels.count;
      levels = { sum: 0, count: 0 };
    }
    if (quiet < TIMES.end) return;
    if (!isTooLong && heard >= TIMES.least) onPiece(lowerRate(kept, rate));
    [isSpeech, loud, kept] = [false, 0, []];
  };
}
