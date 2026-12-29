import { expect, it, vi } from "vitest";
import { memoryRateStore } from "@/adapters/memory/stores";
import { DomainError } from "@/domain/errors";
import { painWords } from "@/domain/pain-words";
import type { UserDoc } from "@/domain/types";
import type { Signs } from "@/ports/pain-sense";
import { LIKELY, soundsLikePain } from "@/services/pain-sense";
import notes from "../fixtures/pain-notes.json";

const NOTHING: Signs = { pain: 0, faint: 0 };
const actor = { kind: "user", userId: "one" } as const;
const QUIET = notes.find((note) => note.hurts && !painWords(note.text))!.text;
function sense(signsIn: () => Promise<Signs>, rate = memoryRateStore()) {
  const painSense = { signsIn: vi.fn(signsIn) };
  return { painSense, ask: (note = QUIET, who: typeof actor | { kind: "user"; userId: string } = actor) => soundsLikePain({ painSense, rate, countForAddress: async () => {}, store: { read: async ({ userId }) => (userId === "gone" ? null : ({} as UserDoc)) } }, who, note) };
}

it("asks from the threshold on, each question with its own", async () => {
  expect(await sense(async () => ({ pain: LIKELY.pain, faint: 0 })).ask()).toEqual({ ask: true });
  expect(await sense(async () => ({ pain: 0, faint: LIKELY.faint })).ask()).toEqual({ ask: true });
  expect(await sense(async () => ({ pain: LIKELY.pain - 0.01, faint: LIKELY.faint - 0.01 })).ask()).toEqual({ ask: false });
});

it("never takes back what the word list has found, and does not send that note away", async () => {
  const { painSense, ask } = sense(async () => NOTHING);
  expect(await ask("my knee hurts")).toEqual({ ask: true });
  expect(painSense.signsIn).not.toHaveBeenCalled();
});

it("asks when there is no answer", async () => {
  expect(await sense(() => Promise.reject(new DomainError("UPSTREAM"))).ask()).toEqual({ ask: true });
});

it("takes no answer for a no only when the words are plainly a question, and believes the service before that", async () => {
  const plain = (signsIn: () => Promise<Signs>, note: string) => soundsLikePain({ painSense: { signsIn }, rate: memoryRateStore(), countForAddress: async () => {}, store: { read: async () => ({}) as UserDoc } }, actor, note, true);
  const silent = () => Promise.reject(new DomainError("UPSTREAM"));
  expect(await plain(silent, "Is my squat form perfect now?")).toEqual({ ask: false });
  expect(await plain(async () => ({ pain: 1, faint: 0 }), "Is my squat form perfect now?")).toEqual({ ask: true });
  expect(await plain(silent, "my knee hurts")).toEqual({ ask: true });
});

it("stops asking the service after 120 notes of one person in a day, and goes on for others", async () => {
  const { painSense, ask } = sense(async () => NOTHING);
  for (let i = 0; i < 120; i++) expect(await ask()).toEqual({ ask: false });
  // Over the limit nobody looks at the note, so the person is asked.
  expect(await ask()).toEqual({ ask: true });
  expect(painSense.signsIn).toHaveBeenCalledTimes(120);
  expect(await ask(QUIET, { kind: "user", userId: "two" })).toEqual({ ask: false });
});

it("sends no note of a person who is gone, and counts none", async () => {
  const rate = memoryRateStore();
  const hit = vi.spyOn(rate, "hit");
  const { painSense, ask } = sense(async () => NOTHING, rate);
  await expect(ask(QUIET, { kind: "user", userId: "gone" })).rejects.toMatchObject({ code: "NOT_SIGNED_IN" });
  expect([painSense.signsIn.mock.calls.length, hit.mock.calls.length]).toEqual([0, 0]);
});
