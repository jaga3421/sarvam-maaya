import type { Measurement, Profile, Weekday } from "@/domain/types";
import { sayDate } from "../home/words";
import { sayHeight, sayWeight } from "../onboarding/body";
import { EXPERIENCE, FOOD, GOALS, KIT, LANGUAGES } from "../onboarding/steps";
import type { Part } from "./edit";

const SHORT: Record<Weekday, string> = { 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun" };
const labelOf = <T,>(options: { value: T; label: string }[], value: T): string => options.find((option) => option.value === value)?.label ?? "";

/** "19:00" → "7:00 PM", as everywhere else. */
export function sayTime(time: string): string {
  const [hours = 0, minutes = "00"] = [Number(time.split(":")[0]), time.split(":")[1]];
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}

export const TITLES: Record<Part, string> = {
  name: "Name and language", body: "Weight and height", food: "Food", experience: "How much you train",
  equipment: "What you have", times: "Times and days", goals: "Goals",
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
      const language = LANGUAGES.find(([code]) => code === profile.language.code)?.[1] ?? "";
      return [profile.displayName, profile.language.mix ? `${language}, mixed with English` : language];
    }
    case "body": {
      const newest = profile.measurements.at(-1);
      return [newest ? sayNumbers(newest, profile.units) : "Not added yet"];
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
        `${profile.weeklyGoal} ${profile.weeklyGoal === 1 ? "workout" : "workouts"} a week, reminder ${profile.reminderMinutes} minutes before`,
      ];
    }
    case "goals": return [profile.goals.map((goal) => labelOf(GOALS, goal)).join(", ")];
  }
}
