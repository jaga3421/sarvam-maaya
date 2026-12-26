import type { StepperValue } from "@/components/ui/Stepper";
import { ProfileInput } from "@/contracts/profile";
import { localDate } from "@/domain/time";
import type {
  BodyArea, Equipment, Experience, FoodPreference, Goal, Instant, LanguageCode, LocalDate, LocalTime, Weekday,
} from "@/domain/types";
import { type Body, NOT_READ } from "./body";

/** What is on the screen, also while it is not complete or not right yet. */
export interface Draft extends Body {
  displayName: string; code: LanguageCode; mix: boolean; timeZone: string; adult: boolean;
  experience: Experience | null;
  /** Empty means not answered. "nothing" is an answer. */
  kit: (Equipment | "nothing")[];
  loadKg: StepperValue;
  workoutTime: LocalTime; callTime: LocalTime; restDays: Weekday[];
  weeklyGoal: StepperValue;
  /** Whether the person set the goal. If not, it follows the rest days. */
  goalChosen: boolean;
  reminderMinutes: 15 | 30;
  goals: Goal[]; food: FoodPreference;
  hurts: (BodyArea | "nothing")[];
  /** The areas that were sent already, before the plan was accepted. The server closes one only when it is told to. */
  sent: { area: BodyArea; since: LocalDate }[];
}
export type Problems = Partial<Record<keyof Draft, string>>;

export const PLAN = 8;
const FIRST_GOAL = 4;

/** The fields of steps 1 to 7. */
const STEPS: (keyof Draft)[][] = [
  ["displayName", "code", "mix", "timeZone", "adult"],
  ["heightCm", "weightKg", "waistCm", "measuredOn"],
  ["experience"],
  ["kit", "loadKg"],
  ["workoutTime", "callTime", "restDays", "weeklyGoal", "reminderMinutes"],
  ["goals", "food"],
  ["hurts"],
];

/** Height and weight start empty: the weight decides which moves are safe, so it is never a guess of ours. */
export const emptyDraft = (timeZone: string): Draft => ({
  displayName: "", code: "en", mix: false, timeZone, adult: false,
  heightCm: null, weightKg: null, waistCm: null, ...NOT_READ,
  experience: null, kit: [], loadKg: null,
  workoutTime: "19:00", callTime: "08:00", restDays: [7], weeklyGoal: FIRST_GOAL, goalChosen: false, reminderMinutes: 30,
  goals: [], food: "none", hurts: [], sent: [],
});

export const hasWeights = ({ kit }: Pick<Draft, "kit">): boolean => kit.includes("dumbbells") || kit.includes("bottles_backpack");
export const mostDays = ({ restDays }: Pick<Draft, "restDays">): number => Math.max(1, 7 - restDays.length);

/** New rest days, and a weekly goal that still fits in the days left. */
export function withRestDays(draft: Draft, restDays: Weekday[]): Partial<Draft> {
  const wanted = draft.goalChosen ? draft.weeklyGoal : FIRST_GOAL;
  return { restDays, weeklyGoal: typeof wanted === "number" ? Math.min(wanted, mostDays({ restDays })) : wanted };
}

/** "nothing" and the other answers exclude each other. */
export function pick<T extends string>(before: (T | "nothing")[], after: (T | "nothing")[]): (T | "nothing")[] {
  if (after.includes("nothing") && !before.includes("nothing")) return ["nothing"];
  return after.filter((item) => item !== "nothing");
}

/** With the same day as before for an area that was sent already, so that it stays one injury. */
const hurting = ({ hurts, sent }: Draft, today: LocalDate): Draft["sent"] =>
  hurts.filter((area) => area !== "nothing").map((area) => ({ area, since: sent.find((old) => old.area === area)?.since ?? today }));

/** What will have been sent after this request. */
export function withSent(draft: Draft, now: Instant): Draft["sent"] {
  const before = draft.sent.filter(({ area }) => !draft.hurts.includes(area));
  return [...before, ...hurting(draft, localDate(now, draft.timeZone))];
}

/** The request. Unanswered questions are left out, so the check below reports them. */
export function requestOf(draft: Draft, now: Instant): Record<string, unknown> {
  const { code, mix, heightCm, weightKg, waistCm, measuredOn, loadKg, kit, hurts, sent } = draft;
  let today = "";
  try {
    today = localDate(now, draft.timeZone);
  } catch {
    // An unknown time zone. The check reports it.
  }
  return {
    displayName: draft.displayName, timeZone: draft.timeZone, language: { code, mix: mix && code !== "en" },
    experience: draft.experience,
    equipment: kit.length > 0 ? kit.filter((item) => item !== "nothing") : undefined,
    ...(hasWeights(draft) && loadKg !== null && { loadKg }),
    workoutTime: draft.workoutTime, callTime: draft.callTime, restDays: draft.restDays, weeklyGoal: draft.weeklyGoal,
    goals: draft.goals, food: draft.food, reminderMinutes: draft.reminderMinutes,
    injuries: hurts.length > 0
      ? [
        ...hurting(draft, today).map((injury) => ({ ...injury, cleared: false, source: "setup" })),
        ...sent.filter(({ area }) => !hurts.includes(area)).map((injury) => ({ ...injury, cleared: true, source: "setup" })),
      ]
      : undefined,
    // A day that is still to come is left out, so that the check reports it.
    measurements: [{ date: measuredOn === null ? today : measuredOn > today ? "" : measuredOn, heightCm, weightKg, ...(waistCm !== null && { waistCm }) }],
    adultConfirmed: draft.adult,
  };
}

export const toProfile = (draft: Draft, now: Instant): ProfileInput => ProfileInput.parse(requestOf(draft, now));

const FIELD_OF: Record<string, keyof Draft> = { language: "code", adultConfirmed: "adult", equipment: "kit", injuries: "hurts", date: "measuredOn" };

function messageFor(field: keyof Draft, draft: Draft): string {
  switch (field) {
    case "displayName": return "Enter your name, up to 40 characters.";
    case "timeZone": return "Choose another time zone.";
    case "adult": return "Maaya is only for people who are 18 or older.";
    case "heightCm": return "Enter 120 to 230 cm, with one decimal at most.";
    case "weightKg": return "Enter 30 to 250 kg, with one decimal at most.";
    case "waistCm": return "Enter 40 to 200 cm, or leave it empty.";
    case "measuredOn": return "Choose the day, up to today.";
    case "experience": return "Choose the closest one.";
    case "kit": return "Choose what you have, or “Nothing”.";
    case "loadKg": return "Enter 0.5 to 30 kg, or leave it empty.";
    case "workoutTime": case "callTime": return "Choose a time.";
    case "restDays": return "Keep at least one day for training.";
    case "weeklyGoal":
      return mostDays(draft) === 1 ? "You train on one day, so enter 1." : `Enter a whole number from 1 to ${mostDays(draft)}.`;
    case "goals": return "Choose at least one.";
    case "hurts": return "Choose an area, or “No, all good”.";
    default: return "Check this answer.";
  }
}

/** Turns the names of wrong request fields, such as "measurements.0.heightCm", into messages on the form. */
export function problemsOf(paths: string[], draft: Draft): Problems {
  const problems: Problems = {};
  for (const path of paths) {
    const parts = path.split(".");
    const name = parts[0] === "measurements" ? parts.at(-1)! : parts[0]!;
    const field = FIELD_OF[name] ?? (name as keyof Draft);
    if (field === "measuredOn" && draft.measuredOn === null) continue;   // it is today, and only the time zone is wrong
    if (field in draft) problems[field] = messageFor(field, draft);
  }
  return problems;
}

/** Answers that pass, for the steps that are not being checked. */
const COMPLETE: Draft = {
  ...emptyDraft("Asia/Kolkata"), displayName: "A", adult: true, heightCm: 165, weightKg: 65, experience: "new", kit: ["nothing"], goals: ["habit"], hurts: ["nothing"],
};

/** What is wrong on one step. It uses the same schema as the server, so the two cannot differ. */
export function checkStep(step: number, draft: Draft, now: Instant): Problems {
  const own = Object.fromEntries((STEPS[step - 1] ?? []).map((field) => [field, draft[field]]));
  const result = ProfileInput.safeParse(requestOf({ ...COMPLETE, ...own }, now));
  return result.success ? {} : problemsOf(result.error.issues.map((issue) => issue.path.join(".")), draft);
}

/** The first step with something wrong, or null. */
export function firstWrong(draft: Draft, now: Instant): { step: number; problems: Problems } | null {
  for (let step = 1; step <= STEPS.length; step++) {
    const problems = checkStep(step, draft, now);
    if (Object.keys(problems).length > 0) return { step, problems };
  }
  return null;
}

export const stepOf = (problems: Problems): number | null => {
  const index = STEPS.findIndex((fields) => fields.some((field) => problems[field]));
  return index < 0 ? null : index + 1;
};
