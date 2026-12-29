import { inchesOf, SIZES, TESTS } from "@/domain/library/sizes";
import type { Measurement, Profile, Weekday } from "@/domain/types";
import { sayDate } from "../home/words";
import { sayHeight, sayWeight } from "../onboarding/body";
import { CALL_AFTER, EXPERIENCE, FOOD, GOALS, KIT, LANGUAGES, sayWeek } from "../onboarding/steps";
import type { Part } from "./edit";

const SHORT: Record<Weekday, string> = { 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun" };
const labelOf = <T,>(options: { value: T; label: string }[], value: T): string => options.find((option) => option.value === value)?.label ?? "";

const NOT_GIVEN = "Not given";

/** "19:00" → "7:00 PM", as everywhere else. */
export function sayTime(time: string): string {
  const [hours = 0, minutes = "00"] = [Number(time.split(":")[0]), time.split(":")[1]];
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}

export const TITLES: Record<Part, string> = {
  name: "About me", language: "Language", body: "Body", food: "Food", experience: "How much you train",
  equipment: "What you have", times: "Times", goals: "Goals",
};

export const sayNumbers = ({ weightKg, heightCm }: Measurement, units?: Profile["units"]): string =>
  `${sayWeight(weightKg, units?.weight)}, ${sayHeight(heightCm, units?.height)}`;

/** Numbers of an earlier day are kept, but the page goes on showing the newest ones, so it has to say so. */
export function sayBodySaved(before: Profile, { measurements }: Profile): string {
  const newest = measurements.at(-1);
  const known = before.measurements.map((one) => JSON.stringify(one));
  const added = measurements.find((one) => !known.includes(JSON.stringify(one)));
  return added && newest && added.date < newest.date ? `Saved for ${sayDate(added.date)}. Your newest numbers are from ${sayDate(newest.date)}.` : "Saved.";
}

/** What is saved now, in one line for each fact. */
export function sayPart(part: Part, profile: Profile): string[] {
  switch (part) {
    case "name": {
      return [
        profile.displayName, `Date of birth: ${profile.bornOn ? sayDate(profile.bornOn) : NOT_GIVEN}`,
        `Time zone: ${profile.timeZone.replaceAll("_", " ")}`,
      ];
    }
    case "language": {
      const language = LANGUAGES.find(([code]) => code === profile.language.code)?.[1] ?? "";
      return [profile.language.mix ? `${language}, mixed with English` : language];
    }
    case "body": {
      const newest = profile.measurements.at(-1);
      if (!newest) return [NOT_GIVEN];
      const isInches = profile.units?.size === "in";
      const extras = [
        ...SIZES.flatMap(({ field, name }) => (newest[field] === undefined ? [] : [`${name}: ${isInches ? `${inchesOf(newest[field])} in` : `${newest[field]} cm`}`])),
        ...TESTS.flatMap(({ field, name }) => (newest[field] === undefined ? [] : [`${name}: ${newest[field]}`])),
      ];
      return [sayNumbers(newest, profile.units), ...extras];
    }
    case "food": return [labelOf(FOOD, profile.food)];
    case "experience": return [labelOf(EXPERIENCE, profile.experience)];
    case "equipment": {
      const kit = profile.equipment.map((item) => labelOf(KIT, item)).join(", ") || "Nothing";
      return [kit, ...(profile.loadKg ? [`${profile.loadKg} kg in each hand`] : [])];
    }
    case "times": {
      const rest = profile.restDays.toSorted().map((day) => SHORT[day]).join(", ") || "none";
      return [
        `Workout at ${sayTime(profile.workoutTime)}, call at ${sayTime(profile.callTime)}`, `Rest days: ${rest}`,
        `${sayWeek({ restDays: profile.restDays, saved: profile })}, reminder ${profile.reminderMinutes} minutes before`,
        `Call after: ${labelOf(CALL_AFTER, profile.callAfterMinutes ?? 60)} from the start`,
      ];
    }
    case "goals": return [profile.goals.map((goal) => labelOf(GOALS, goal)).join(", ")];
  }
}
