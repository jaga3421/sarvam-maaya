import { expect, it } from "vitest";
import { FinishRequest } from "@/contracts/calls";
import { callWords } from "@/live/call-words";

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

it("keeps a sentence that grows once, and a new one of the same person apart", () => {
  const words = callWords();
  for (const text of ["It", "It was", "It was hard.", "My knee is fine."]) words.add({ who: "you", text });
  words.add({ who: "coach", text: "My knee is fine. Good." });
  expect(words.get()).toEqual([{ who: "you", text: "It was hard." }, { who: "you", text: "My knee is fine." }, { who: "coach", text: "My knee is fine. Good." }]);
});

it.each([["many short lines", 300, "yes"], ["long Tamil lines", 100, "வலிக்குது ".repeat(80)]])("%s still fit in the end of a call, newest first", (_, count, text) => {
  const words = callWords();
  for (let i = 0; i < count; i++) words.add({ who: i % 2 ? "you" : "coach", text: `${i} ${text}` });
  const body = { by: "user", seconds: 9, transcript: words.get() };
  expect(FinishRequest.safeParse(body).success).toBe(true);
  expect(bytes(body)).toBeLessThan(40_000);
  expect(body.transcript.length).toBeGreaterThan(10);
  expect(body.transcript.at(-1)!.text).toMatch(new RegExp(`^${count - 1} `));
});
