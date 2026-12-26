import { expect, it } from "vitest";
import { ProfileInput } from "@/contracts/profile";
import type { Profile } from "@/domain/types";
import { checkStep } from "@/features/onboarding/draft";
import { draftOf, hasLostResistance, type Part, STEP_OF, withCleared, withPart } from "@/features/settings/edit";
import { sayPart, sayTime } from "@/features/settings/words";
import { injury, NOW, profileOf } from "../domain/build";

const PARTS = Object.keys(STEP_OF) as Part[];
const profile = profileOf({ loadKg: 3, injuries: [injury("knee"), injury("hip", true)] });
const withoutIds = ({ injuries, ...rest }: Profile) => ({ ...rest, injuries: injuries.map(({ id: _id, ...other }) => other) });

it.each(PARTS.filter((part) => part !== "body"))("%s: an untouched form changes nothing and passes", (part) => {
  expect(checkStep(STEP_OF[part], draftOf(profile), NOW)).toEqual({});
  expect(withPart(profile, part, draftOf(profile), NOW)).toEqual(withoutIds(profile));
});

it("saves only its own part, on top of what changed elsewhere meanwhile", () => {
  const draft = { ...draftOf(profile), displayName: "Meera", food: "vegan" as const };
  const newer = { ...profile, injuries: [...profile.injuries, injury("wrist")], reminderMinutes: 15 as const };
  const saved = withPart(newer, "food", draft, NOW);
  expect(saved).toMatchObject({ displayName: "Asha", food: "vegan", reminderMinutes: 15 });
  expect(saved.injuries.map(({ area, cleared }) => [area, cleared])).toEqual([["knee", false], ["hip", true], ["wrist", false]]);
});

it("drops the weight in each hand with the last thing that has one", () => {
  const saved = withPart(profile, "equipment", { ...draftOf(profile), kit: ["band"] }, NOW);
  expect(saved.equipment).toEqual(["band"]);
  expect(saved).not.toHaveProperty("loadKg");
  const nothing = withPart(profile, "equipment", { ...draftOf(profile), kit: ["nothing"] }, NOW);
  expect(nothing.equipment).toEqual([]);
  expect(hasLostResistance(profile, { ...profile, ...nothing, injuries: [] })).toBe(true);
  expect(hasLostResistance(profile, { ...profile, ...saved, injuries: [] })).toBe(false);
});

it("adds one measurement a day, and never more than the server takes", () => {
  const weigh = (from: Profile, weightKg: number) => withPart(from, "body", { ...draftOf(from), weightKg }, NOW).measurements;
  const once = weigh(profile, 63);
  expect(once).toEqual([...profile.measurements, { date: "2026-12-26", heightCm: 162, weightKg: 63 }]);
  expect(weigh({ ...profile, measurements: once }, 62.5).map(({ weightKg }) => weightKg)).toEqual([64, 62.5]);
  const many = Array.from({ length: 50 }, (_, i) => ({ date: `2026-${i < 25 ? "10" : "11"}-${String((i % 25) + 1).padStart(2, "0")}`, heightCm: 162, weightKg: 70 }));
  expect(weigh({ ...profile, measurements: many }, 63)).toHaveLength(50);
});

it("clears one injury and keeps the others", () => {
  const input = withCleared(profile, "injury-knee");
  expect(ProfileInput.safeParse(input).success).toBe(true);
  expect(input.injuries.map(({ area, cleared }) => [area, cleared])).toEqual([["knee", true], ["hip", true]]);
});

it("says in words what is saved", () => {
  expect(["00:05", "08:00", "12:30", "19:00"].map(sayTime)).toEqual(["12:05 AM", "8:00 AM", "12:30 PM", "7:00 PM"]);
  expect(sayPart("equipment", profile)).toEqual(["Mat, Dumbbells", "3 kg in each hand"]);
  expect(sayPart("equipment", { ...profile, equipment: [], loadKg: undefined })).toEqual(["Nothing"]);
  expect(sayPart("times", profile)).toEqual(["Workout at 7:00 PM, call at 8:00 AM", "Rest days: Sun", "4 workouts a week, reminder 30 minutes before"]);
  expect(sayPart("body", profile)).toEqual(["64 kg, 162 cm"]);
});
