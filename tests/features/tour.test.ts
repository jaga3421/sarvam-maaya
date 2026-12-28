import { expect, it } from "vitest";
import { startsTour, stepsOn } from "@/features/tour/steps";

it("shows only what is on the page, in its order", () => {
  expect(stepsOn(() => true).map(({ target }) => target)).toEqual(["today", "talk-now", "workout-done", "streak", "plan", "call-maaya"]);
  expect(stepsOn((target) => !["talk-now", "workout-done"].includes(target)).map(({ target }) => target)).toEqual(["today", "streak", "plan", "call-maaya"]);
  expect(stepsOn(() => false)).toEqual([]);
});

it.each([
  ["a demo person was just chosen", { key: "1", isDemo: true, seen: false }, true],
  ["a demo person came another way", { key: null, isDemo: true, seen: false }, false],
  ["a demo person has closed it", { key: "me", isDemo: true, seen: false }, false],
  ["an account is new", { key: null, isDemo: false, seen: false }, true],
  ["an account has skipped it in this tab", { key: "me", isDemo: false, seen: false }, false],
  ["somebody else has closed it in this tab", { key: "other", isDemo: false, seen: false }, true],
  ["an account has seen it", { key: null, isDemo: false, seen: true }, false],
  ["the menu asks for it again", { key: "1", isDemo: false, seen: true }, true],
])("%s", (_, state, starts) => expect(startsTour({ owner: "me", ...state })).toBe(starts));
