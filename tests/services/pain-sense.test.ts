import { expect, it, vi } from "vitest";
import { memoryRateStore } from "@/adapters/memory/stores";
import { DomainError } from "@/domain/errors";
import { painWords } from "@/domain/pain-words";
import { LIKELY, soundsLikePain } from "@/services/pain-sense";
import notes from "../fixtures/pain-notes.json";

const actor = { kind: "user", userId: "one" } as const;
const QUIET = notes.find((note) => note.hurts && !painWords(note.text))!.text;
function sense(likely: () => Promise<number>, rate = memoryRateStore()) {
  const painSense = { likely: vi.fn(likely) };
  return { painSense, ask: (note = QUIET, who: typeof actor | { kind: "user"; userId: string } = actor) => soundsLikePain({ painSense, rate, countForAddress: async () => {} }, who, note) };
}

it("asks from the threshold on", async () => {
  expect(await sense(async () => LIKELY).ask()).toEqual({ ask: true });
  expect(await sense(async () => LIKELY - 0.01).ask()).toEqual({ ask: false });
});

it("never takes back what the word list has found, and does not send that note away", async () => {
  const { painSense, ask } = sense(async () => 0);
  expect(await ask("my knee hurts")).toEqual({ ask: true });
  expect(painSense.likely).not.toHaveBeenCalled();
});

it("without an answer the word list decides alone", async () => {
  expect(await sense(() => Promise.reject(new DomainError("UPSTREAM"))).ask()).toEqual({ ask: false });
});

it("stops asking the service after 60 notes of one person in a day, and goes on for others", async () => {
  const { painSense, ask } = sense(async () => 1);
  for (let i = 0; i < 60; i++) expect(await ask()).toEqual({ ask: true });
  expect(await ask()).toEqual({ ask: false });
  expect(painSense.likely).toHaveBeenCalledTimes(60);
  expect(await ask(QUIET, { kind: "user", userId: "two" })).toEqual({ ask: true });
});
