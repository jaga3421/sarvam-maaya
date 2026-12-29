import { describe, expect, it } from "vitest";
import type { MeasurementsDraft } from "@/contracts/documents";
import { ProfileInput } from "@/contracts/profile";
import type { Profile } from "@/domain/types";
import { fillIn } from "@/features/onboarding/body";
import { checkStep, type Draft } from "@/features/onboarding/draft";
import { draftOf, hasLostResistance, type Part, replacedBy, STEP_OF, withAgain, withCleared, withPart } from "@/features/settings/edit";
import { sayBodySaved, sayPart, sayTime } from "@/features/settings/words";
import { injury, NOW, profileOf } from "../domain/build";

const PARTS = Object.keys(STEP_OF) as Part[];
const profile = profileOf({ loadKg: 3, injuries: [injury("knee"), injury("hip", true)] });
const withoutIds = ({ injuries, ...rest }: Profile) => ({ ...rest, injuries: injuries.map(({ id: _id, ...other }) => other) });

it.each(PARTS.filter((part) => part !== "body"))("%s: an untouched form changes nothing and passes", (part) => {
  expect(checkStep(STEP_OF[part], draftOf(profile), NOW)).toEqual({});
  expect(withPart(profile, part, draftOf(profile), NOW)).toEqual(withoutIds(profile));
});

it("keeps a saved number of workouts a week until the rest days change", () => {
  const times = (changes: Partial<Draft>) => withPart(profile, "times", { ...draftOf(profile), ...changes }, NOW).weeklyGoal;
  expect(profile).toMatchObject({ weeklyGoal: 4, restDays: [7] });
  expect(times({ workoutTime: "20:00", callTime: "19:00" })).toBe(4);
  expect(times({ restDays: [6, 7] })).toBe(5);
  expect(withAgain(profile, [draftOf(profile)], { ...draftOf(profile), food: "vegan" }, NOW).weeklyGoal).toBe(4);
  expect(withAgain(profile, [draftOf(profile)], { ...draftOf(profile), restDays: [6, 7] }, NOW).weeklyGoal).toBe(5);
  // Saved before the check for it.
  expect(sayPart("times", { ...profile, weeklyGoal: 7 })[2]).toContain("6 workouts a week");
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

describe("numbers from a page", () => {
  const read = (date: string | null, more: object = {}): MeasurementsDraft => ({
    kind: "measurements", date: date === null ? null : { value: date, check: false }, heightCm: null, weightKg: { value: 71.7, check: false }, waistCm: null, unused: [], ...more,
  });
  const filled = (from: Profile, date: string | null) => ({ ...draftOf(from), ...fillIn(draftOf(from), read(date), "2026-12-26") });
  const save = (from: Profile, date: string | null) => withPart(from, "body", filled(from, date), NOW).measurements;
  const three = { ...profile, measurements: ["2026-10-01", "2026-11-03", "2026-12-20"].map((date) => ({ date, heightCm: 162, weightKg: 64 })) };

  it("get the date of the page and stay in order", () => {
    expect(save(three, "2026-11-20").map(({ date, weightKg }) => [date, weightKg])).toEqual([["2026-10-01", 64], ["2026-11-03", 64], ["2026-11-20", 71.7], ["2026-12-20", 64]]);
    expect(save(three, "2025-01-05").map(({ date }) => date)[0]).toBe("2025-01-05");
    expect(save(three, null).at(-1)).toEqual({ date: "2026-12-26", heightCm: 162, weightKg: 71.7 });
  });
  it("replace the ones of the same day, which is asked first", () => {
    expect(replacedBy(three, filled(three, "2026-11-03"))).toEqual(three.measurements[1]);
    expect(save(three, "2026-11-03").map(({ date, weightKg }) => [date, weightKg])).toEqual([["2026-10-01", 64], ["2026-11-03", 71.7], ["2026-12-20", 64]]);
    expect(replacedBy(three, filled(three, "2026-11-04"))).toBeNull();
    const same = { ...three, measurements: [{ date: "2026-11-03", heightCm: 162, weightKg: 71.7 }] };
    expect(replacedBy(same, filled(same, "2026-11-03"))).toBeNull();
    expect(replacedBy({ ...three, measurements: [{ date: "2026-12-26", heightCm: 162, weightKg: 64 }] }, { ...draftOf(three), weightKg: 60 })).toBeNull();
  });
  it("are kept also when the list is full and they are the oldest", () => {
    const full = { ...profile, measurements: Array.from({ length: 50 }, (_, i) => ({ date: `2026-${i < 25 ? "10" : "11"}-${String((i % 25) + 1).padStart(2, "0")}`, heightCm: 162, weightKg: 70 })) };
    const saved = save(full, "2026-01-05");
    expect([saved.length, saved[0]!.date, saved[1]!.date]).toEqual([50, "2026-01-05", "2026-10-02"]);
  });
  it("say when they are not the newest", () => {
    const after = (date: string | null) => sayBodySaved(three, { ...three, measurements: save(three, date) });
    expect(after("2026-11-03")).toBe("Saved for 3 November 2026. Your newest numbers are from 20 December 2026.");
    expect([after("2026-12-20"), after(null)]).toEqual(["Saved.", "Saved."]);
  });
  it("need a day that is not still to come", () => {
    const check = (measuredOn: string | null) => Object.keys(checkStep(2, { ...draftOf(profile), measuredOn }, NOW));
    expect([check(null), check("2026-12-26"), check("2026-12-27"), check("")]).toEqual([[], [], ["measuredOn"], ["measuredOn"]]);
  });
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
  expect(sayPart("times", profile)).toEqual(["Workout at 7:00 PM, call at 8:00 AM", "Rest days: Sun", "4 workouts a week, reminder 30 minutes before", "Call after: 1 hour from the start"]);
  expect(sayPart("body", profile)).toEqual(["64 kg, 162 cm"]);
});

it("shows a person without numbers, and takes the first ones", () => {
  const empty = profileOf({ measurements: [] });
  expect(draftOf(empty)).toMatchObject({ heightCm: null, weightKg: null, waistCm: null });
  expect(sayPart("body", empty)).toEqual(["Not given"]);
  const { measurements } = withPart(empty, "body", { ...draftOf(empty), heightCm: 160, weightKg: 60 }, NOW);
  expect(measurements).toMatchObject([{ heightCm: 160, weightKg: 60 }]);
  expect(sayBodySaved(empty, { ...empty, measurements })).toBe("Saved.");
  expect(withPart(empty, "food", { ...draftOf(empty), food: "vegan" }, NOW)).toMatchObject({ food: "vegan", measurements: [] });
});

describe("the setup once more", () => {
  const start = draftOf(profile);
  const again = (changes: object, from: Profile = profile) => withAgain(from, [start], { ...start, ...changes }, NOW);
  it("changes nothing when nothing was changed", () => expect(again({})).toEqual(withoutIds(profile)));
  it("sends only what was changed here, and keeps a change from another device", () => {
    const newer = { ...profile, displayName: "Meera", workoutTime: "07:00", callTime: "06:00", equipment: ["mat" as const], loadKg: undefined, injuries: [injury("knee", true)] };
    const saved = again({ food: "vegan" }, newer);
    expect(saved).toMatchObject({ displayName: "Meera", workoutTime: "07:00", callTime: "06:00", equipment: ["mat"], food: "vegan" });
    expect(saved.loadKg).toBeUndefined();
    // Not reported again, because it was cleared elsewhere.
    expect(saved.injuries.map(({ area, cleared }) => [area, cleared])).toEqual([["knee", true]]);
  });
  it("writes no usual value as an answer for somebody who never gave one, also after a failed try", () => {
    const { units: __, callAfterMinutes: ___, handsFree: ____, ...old } = profile;
    const shown = draftOf(old);
    for (const starts of [[shown], [shown, { ...shown, sent: [] }]]) {
      const saved = withAgain(old, starts, shown, NOW);
      for (const field of ["units", "callAfterMinutes", "handsFree"]) expect(saved).not.toHaveProperty(field);
    }
  });
  it("takes back what was sent from here before", () => {
    const first = { ...start, displayName: "Meera", hurts: [...start.hurts, "ankle" as const] };
    const stored = { ...profile, displayName: "Meera", injuries: [...profile.injuries, injury("ankle")] };
    const saved = withAgain(stored, [start, first], start, NOW);
    expect(saved.displayName).toBe("Asha");
    expect(saved.injuries.map(({ area, cleared }) => [area, cleared])).toEqual([["knee", false], ["hip", true], ["ankle", true]]);
  });
  it("keeps what was measured before and what was reported elsewhere", () => {
    const newer = { ...profile, tourSeen: true as const, injuries: [...profile.injuries, injury("wrist")] };
    const saved = again({ weightKg: 63, hurts: ["ankle"] }, newer);
    expect(saved.measurements).toEqual([...profile.measurements, { date: "2026-12-26", heightCm: 162, weightKg: 63 }]);
    expect(saved.injuries.map(({ area, cleared }) => [area, cleared])).toEqual([["knee", true], ["hip", true], ["wrist", false], ["ankle", false]]);
    expect(saved.tourSeen).toBe(true);
    expect(again({ skipsBody: true, weightKg: null }).measurements).toEqual(profile.measurements);
  });
  it("drops the weight in each hand with the last thing that has one", () => expect(again({ kit: ["mat"] })).not.toHaveProperty("loadKg"));
});

describe("the newer facts", () => {
  const old = profileOf({ bornOn: undefined, units: undefined, callAfterMinutes: undefined, handsFree: undefined });
  it("are shown as not given, and an old profile still saves", () => {
    expect(sayPart("name", old)).toEqual(["Asha", "Date of birth: Not given", "Time zone: Asia/Kolkata"]);
    expect(sayPart("language", old)).toEqual(["English"]);
    expect(sayPart("body", { ...old, measurements: [] })).toEqual(["Not given"]);
    expect(checkStep(1, draftOf(old), NOW)).toEqual({});
    expect(withPart(old, "name", { ...draftOf(old), displayName: "Meera" }, NOW)).toMatchObject({ displayName: "Meera" });
  });
  it("can be changed, each in its part", () => {
    const saved = withPart(old, "name", { ...draftOf(old), bornOn: "1998-05-05" }, NOW);
    expect(saved).toMatchObject({ bornOn: "1998-05-05" });
    expect(withPart(old, "times", { ...draftOf(old), callAfterMinutes: 90, handsFree: false }, NOW)).toMatchObject({ callAfterMinutes: 90, handsFree: false });
    const inPounds = withPart(old, "body", { ...draftOf(old), units: { height: "ft", weight: "lb" } }, NOW);
    expect(inPounds.units).toEqual({ height: "ft", weight: "lb" });
    expect(inPounds.measurements).toEqual(old.measurements);
  });
  it("refuses somebody under 18, and a date that was taken out", () => {
    const born = { ...old, bornOn: "1998-05-05" };
    expect(checkStep(1, { ...draftOf(old), bornOn: "2008-12-27" }, NOW)).toEqual({ bornOn: "Maaya is only for people who are 18 or older." });
    expect(checkStep(1, { ...draftOf(born), bornOn: "" }, NOW)).toEqual({ bornOn: "Enter your date of birth." });
  });
});
