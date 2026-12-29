import { expect, it } from "vitest";
import { cutPieces, lowerRate, TALK } from "@/live/pieces";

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
it("sends nothing for silence or a click", () => {
  expect(play([10, 0.001]).pieces).toEqual([]);
  expect(play([1, 0.001], [0.04, 0.5], [2, 0.001]).pieces).toEqual([]);
  expect(play([1, 0.001], [0.1, 0.5], [2, 0.001]).pieces).toEqual([]);
});
it("sends a long sentence too, because it can tell of pain, whole or in two pieces of at most 10 seconds", () => {
  expect(play([1, 0.001], [8, 0.2], [1, 0.001]).pieces).toHaveLength(1);
  const pieces = play([1, 0.001], [14, 0.2], [1, 0.001]).pieces;
  expect(pieces).toHaveLength(2);
  expect(pieces[0]! + pieces[1]!).toBeGreaterThan(14);
  for (let seconds = 8; seconds < 24; seconds += 0.75) {
    for (const length of play([1, 0.001], [seconds, 0.2], [1, 0.001]).pieces) expect(length).toBeLessThanOrEqual(10);
  }
});
it("sends no more than two pieces of what goes on and on, such as music", () => {
  expect(play([1, 0.001], [120, 0.2], [2, 0.001]).pieces).toHaveLength(2);
});
it("hears a loud word over music that has been on for a while", () => {
  expect(play([1, 0.001], [30, 0.05], [0.5, 0.4], [2, 0.05]).pieces).toHaveLength(3);
});
it("lowers the rate by the mean", () => {
  expect([...lowerRate([Float32Array.of(0, 0.5, 1), Float32Array.of(-1, -1, -1)], 48_000)]).toEqual([0.5, -1]);
  expect(lowerRate([new Float32Array(44_100)], 44_100)).toHaveLength(16_000);
});

/** The same, for a form: long speech goes out in parts of at most 12 seconds. */
function talk(parts: [seconds: number, level: number][], isStopped = false) {
  const pieces: number[] = [];
  const cut = cutPieces(RATE, (samples) => pieces.push(samples.length / 16_000), () => {}, TALK);
  for (const [seconds, level] of parts) {
    for (let i = 0; i < Math.round(seconds * 50); i++) cut(Float32Array.from({ length: BLOCK }, (_, j) => level * (j % 2 ? 1 : -1)));
  }
  if (isStopped) cut.finish();
  return pieces;
}

it("cuts long speech at its quietest moment, and loses nothing", () => {
  const pieces = talk([[1, 0.001], [10, 0.2], [0.1, 0.02], [8, 0.2], [1, 0.001]]);
  expect(pieces).toHaveLength(2);
  expect(pieces[0]).toBeGreaterThan(10);
  expect(pieces[0]).toBeLessThan(10.5);
  expect(pieces[0]! + pieces[1]!).toBeGreaterThan(18);
  for (const length of talk([[1, 0.001], [40, 0.2], [1, 0.001]])) expect(length).toBeLessThanOrEqual(12);
});
it("sends no second piece for the quiet after a long sentence", () => {
  expect(talk([[1, 0.001], [11.6, 0.2], [2, 0.001]])).toHaveLength(1);
});
it("gives what is still being said when it is stopped, and nothing without speech", () => {
  expect(talk([[1, 0.001], [0.5, 0.2]], true)).toHaveLength(1);
  expect(talk([[1, 0.001], [0.5, 0.2], [1, 0.001]], true)).toHaveLength(1);
  expect(talk([[5, 0.001]], true)).toEqual([]);
  expect(talk([[1, 0.001], [0.1, 0.2]], true)).toEqual([]);
});
