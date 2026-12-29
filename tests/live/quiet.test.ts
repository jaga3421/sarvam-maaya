import { describe, expect, it } from 'vitest';
import { endOfSpeech, type Heard } from '@/live/quiet';

/** Plays levels, each for so many milliseconds, and gives the first answer that ends it, with its time. */
function play(...parts: [level: number, ms: number][]): [Heard, number] {
  const look = endOfSpeech(0);
  let at = 0;
  let last: Heard = 'waiting';
  for (const [level, ms] of parts) {
    for (const until = at + ms; at < until;) {
      at += 100;
      last = look(level, at);
      if (last === 'over' || last === 'nobody') return [last, at];
    }
  }
  return [last, at];
}

describe('the end of a sentence', () => {
  it('comes after a long pause', () => expect(play([0.005, 1_000], [0.3, 2_000], [0.005, 5_000])).toEqual(['over', 4_600]));
  it('is not a short pause', () => expect(play([0.3, 1_000], [0.005, 1_000], [0.3, 1_000], [0.005, 1_000])[0]).toBe('speaking'));
  it('comes also in a room with a fan', () => expect(play([0.03, 3_000], [0.4, 3_000], [0.03, 3_000])).toEqual(['over', 7_600]));
  it('needs more than a click', () => expect(play([0.005, 1_000], [0.5, 100], [0.005, 3_000])[0]).toBe('waiting'));
  it('says when nobody speaks', () => expect(play([0.005, 20_000])).toEqual(['nobody', 12_000]));
  it('lets somebody speak for long', () => expect(play([0.3, 28_000])[0]).toBe('speaking'));
});
