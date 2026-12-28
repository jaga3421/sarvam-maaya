import { expect, it } from "vitest";
import type { MoveView } from "@/contracts/calls";
import { opensInChat } from "@/features/live/finish";

const items = [{ exerciseId: "squat" }] as MoveView[];
/** Begun at 23:40 in Kolkata. */
const evening = {
  workout: { date: "2026-12-26", items }, done: { squat: [{ reps: 8 }] }, isHurt: false, isOnline: true, isKept: true,
  now: "2026-12-26T18:15:00.000Z", timeZone: "Asia/Kolkata",
};

it("opens the chat for the workout of today", () => expect(opensInChat(evening)).toBe(true));

it("stays with the log after midnight where the person lives, and only there", () => {
  const later = { ...evening, now: "2026-12-26T18:45:00.000Z" };
  expect(opensInChat(later)).toBe(false);
  expect(opensInChat({ ...later, timeZone: "UTC" })).toBe(true);
});

it("stays with the log without a connection, without kept sets and after a pain", () => {
  expect(opensInChat({ ...evening, isOnline: false })).toBe(false);
  expect(opensInChat({ ...evening, isKept: false })).toBe(false);
  expect(opensInChat({ ...evening, isHurt: true })).toBe(false);
});

it("still knows after a reload that a move with sets was taken out", () => {
  expect(opensInChat({ ...evening, done: { ...evening.done, push_up: [{ reps: 5 }] } })).toBe(false);
  expect(opensInChat({ ...evening, done: { ...evening.done, push_up: [] } })).toBe(true);
});
