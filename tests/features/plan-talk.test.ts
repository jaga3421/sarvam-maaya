import { expect, it } from "vitest";
import { changeOf, piecesOf } from "@/features/onboarding/plan-talk";
import { NOW, profileOf } from "../domain/build";

const profile = profileOf();

it("shows only what a talk changes, and saves it into the newest profile", () => {
  const change = changeOf(profile, [{ goals: ["mobility"] }, { restDays: [6, 7], workoutTime: "18:00", hasPlan: true, displayName: "Eve" }], NOW)!;
  expect(change.profile).toMatchObject({ goals: ["mobility"], restDays: [6, 7], workoutTime: "18:00", callTime: "17:30", displayName: profile.displayName });
  expect(change.lines).toEqual(expect.arrayContaining(["Workout at 6:00 PM, call at 5:30 PM", "Rest days: Sat, Sun", "Move more freely"]));
});
it("nothing asked for is no change", () => {
  expect(changeOf(profile, [], NOW)).toBeNull();
  expect(changeOf(profile, [{}, { workoutTime: profile.workoutTime }], NOW)?.profile.workoutTime ?? profile.workoutTime).toBe(profile.workoutTime);
});
it("cuts a long talk into pieces, and keeps the newest", () => {
  expect(piecesOf(["one", "two"], 10)).toEqual(["one two"]);
  expect(piecesOf(["aaaa", "bbbb", "cccc", "dddd"], 5)).toEqual(["bbbb", "cccc", "dddd"]);
  expect(piecesOf([], 10)).toEqual([]);
});
