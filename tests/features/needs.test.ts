import { expect, it } from "vitest";
import { emptyDraft, needsOf, PAGE } from "@/features/onboarding/draft";

const NOW = "2026-12-26T02:35:00.000Z";
const done = (page: number, changes = {}) => {
  const { needs, canGoOn } = needsOf(page, { ...emptyDraft("Asia/Kolkata"), ...changes }, NOW);
  return [needs.filter(({ isDone }) => isDone).map(({ name }) => name), canGoOn];
};

it("a page can be left once everything it needs is there and right", () => {
  expect(done(PAGE.about)).toEqual([[], false]);
  expect(done(PAGE.about, { displayName: "Asha" })).toEqual([["Name"], false]);
  expect(done(PAGE.about, { displayName: "Asha", bornOn: "1998-05-05" })).toEqual([["Name", "Date of birth"], true]);
  // Too young is not done.
  expect(done(PAGE.about, { displayName: "Asha", bornOn: "2015-05-05" })).toEqual([["Name"], false]);
  expect(done(PAGE.body, { heightCm: 162, skipsBody: true })).toEqual([["Height"], false]);
  expect(done(PAGE.training, { experience: "new", kit: ["mat"], goals: ["habit"], hurts: ["nothing"] })).toEqual([["Experience", "Equipment", "Goal", "Pain"], true]);
  expect(done(PAGE.times)).toEqual([[], true]);
});
