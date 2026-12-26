import { expect, it } from "vitest";
import { cutPieces, lowerRate } from "@/live/pieces";

const RATE = 16_000;
const BLOCK = RATE / 50;
/** Plays [seconds, level] one after the other, and gives the length of every piece in seconds. */
function play(...parts: [seconds: number, level: number][]) {
  const pieces: number[] = [];
  let starts = 0;
  const cut = cutPieces(RATE, (samples) => pieces.push(samples.length / 16_000), () => starts++);
  for (const [seconds, level] of parts) {
    for (let i = 0; i < Math.round(seconds * 50); i++) cut(Float32Array.from({ length: BLOCK }, (_, j) => level * (j % 2 ? 1 : -1)));
  }
  return { pieces, starts };
}

it("cuts out a word, with a little of what was before it", () => {
  const { pieces, starts } = play([1, 0.001], [0.5, 0.2], [1, 0.001]);
  expect(starts).toBe(1);
  expect(pieces).toHaveLength(1);
  expect(pieces[0]).toBeGreaterThan(1.1);
  expect(pieces[0]).toBeLessThan(1.35);
});
it("cuts out each of two words, and leaves a short pause inside one", () => {
  expect(play([1, 0.001], [0.4, 0.2], [1, 0.001], [0.4, 0.2], [1, 0.001]).pieces).toHaveLength(2);
  expect(play([1, 0.001], [0.4, 0.2], [0.2, 0.001], [0.4, 0.2], [1, 0.001]).pieces).toHaveLength(1);
});
it("sends nothing for silence, a click, or sound that goes on for more than 4 seconds", () => {
  expect(play([10, 0.001]).pieces).toEqual([]);
  expect(play([1, 0.001], [0.04, 0.5], [2, 0.001]).pieces).toEqual([]);
  expect(play([1, 0.001], [0.1, 0.5], [2, 0.001]).pieces).toEqual([]);
  expect(play([1, 0.001], [30, 0.2], [2, 0.001]).pieces).toEqual([]);
});
it("never sends more than 4 seconds", () => {
  for (let seconds = 2; seconds < 5; seconds += 0.25) {
    for (const length of play([1, 0.001], [seconds, 0.2], [1, 0.001]).pieces) expect(length).toBeLessThanOrEqual(4);
  }
});
it("hears a loud word over music that has been on for a while", () => {
  expect(play([1, 0.001], [10, 0.05], [0.5, 0.4], [2, 0.05]).pieces).toHaveLength(1);
});
it("lowers the rate by the mean", () => {
  expect([...lowerRate([Float32Array.of(0, 0.5, 1), Float32Array.of(-1, -1, -1)], 48_000)]).toEqual([0.5, -1]);
  expect(lowerRate([new Float32Array(44_100)], 44_100)).toHaveLength(16_000);
});
