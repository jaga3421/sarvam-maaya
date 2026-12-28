import type { StepperValue } from "@/components/ui/Stepper";
import { ProfileInput } from "@/contracts/profile";
import { isAdult, isBirthday } from "@/domain/age";
import type { FormFields } from "@/domain/form-fields";
import { localDate } from "@/domain/time";
import type {
  BodyArea, Equipment, Experience, FoodPreference, Goal, Instant, LanguageCode, LocalDate, LocalTime, Profile, Weekday,
} from "@/domain/types";
import { type Body, NOT_READ, NUMBERS, typeIn } from "./body";

/** What is on the screen, also while it is not complete or not right yet. */
export interface Draft extends Body {
  displayName: string; code: LanguageCode; mix: boolean; timeZone: string;
  bornOn: LocalDate | ""; place: string;
  /** Whether an old profile without a date of birth has said so. With a date, the date decides. */
  adult: boolean;
  /** How the numbers are shown. They are always kept in cm and kg. */
  units: NonNullable<Profile["units"]>;
  /** The person went on without their numbers, so none are sent. */
  skipsBody: boolean;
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

/** The pages of the setup. The last one shows the plan. */
export const PAGE = { about: 1, body: 2, cards: 3, training: 4, times: 5, plan: 6 } as const;
const FIRST_GOAL = 4;

/** The fields that belong together. Settings shows some of them alone, each with the number of its group, from 1 on. */
const STEPS: (keyof Draft)[][] = [
  ["displayName", "code", "mix", "timeZone", "bornOn", "place", "adult"],
  ["heightCm", "weightKg", "waistCm", "measuredOn", "units", "skipsBody"],
  ["experience"],
  ["kit", "loadKg"],
  ["workoutTime", "callTime", "restDays", "weeklyGoal", "reminderMinutes"],
  ["goals", "food"],
  ["hurts"],
];
/** The fields of each page. The time zone comes from the device, so it is only shown when it does not hold. */
const PAGES: (keyof Draft)[][] = [
  ["displayName", "bornOn", "place", "adult"], STEPS[1]!, [], ["code", "mix", "timeZone", "experience", "kit", "loadKg", "goals", "food", "hurts"], STEPS[4]!,
];

/** Height and weight start empty: the weight decides which moves are safe, so it is never a guess of ours. */
export const emptyDraft = (timeZone: string): Draft => ({
  displayName: "", code: "en", mix: false, timeZone, bornOn: "", place: "", adult: false, units: { height: "cm", weight: "kg" }, skipsBody: false,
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

/** What somebody said, on top of what the form has. It counts as typed, so a photo does not replace it. */
export function applyFields(draft: Draft, fields: FormFields): Partial<Draft> {
  const { displayName, bornOn, place, units, language, experience, equipment, loadKg, goals, food, hurts, workoutTime, callTime, restDays } = fields;
  let body: Draft = draft;
  for (const field of NUMBERS) if (fields[field] !== undefined) body = { ...body, ...typeIn(body, field, fields[field]) };
  const listOf = <T extends string>(said: T[] | "nothing"): (T | "nothing")[] => (said === "nothing" ? ["nothing"] : said);
  return {
    ...(displayName !== undefined && { displayName }), ...(bornOn !== undefined && { bornOn }), ...(place !== undefined && { place }),
    ...(body !== draft && { heightCm: body.heightCm, weightKg: body.weightKg, waistCm: body.waistCm, typed: body.typed, fromPhoto: body.fromPhoto }),
    ...(units && { units: { ...draft.units, ...units } }),
    ...(language && { code: language.code, mix: language.mix }), ...(experience && { experience }), ...(equipment && { kit: listOf(equipment) }),
    ...(loadKg !== undefined && { loadKg }), ...(goals && { goals }), ...(food && { food }), ...(hurts && { hurts: listOf(hurts) }),
    ...(workoutTime && { workoutTime }), ...(callTime && { callTime }), ...(restDays && withRestDays(draft, restDays)),
  };
}

/** "Skip to next": leaves out what is empty or wrong, and keeps numbers that are right. */
export function skipBody(draft: Draft, now: Instant): Partial<Draft> {
  const isRight = (changes: Partial<Draft>) => Object.keys(checkPage(PAGE.body, { ...draft, skipsBody: false, ...changes }, now)).length === 0;
  if (isRight({})) return { skipsBody: false };
  const without = { waistCm: null, measuredOn: null };
  return isRight(without) ? { ...without, skipsBody: false } : { skipsBody: true };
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
  const dayForAge = today || localDate(now, "UTC");
  return {
    displayName: draft.displayName, ...(draft.bornOn && { bornOn: draft.bornOn }), place: draft.place, units: draft.units, timeZone: draft.timeZone, language: { code, mix: mix && code !== "en" },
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
    measurements: draft.skipsBody ? [] : [{ date: measuredOn === null ? today : measuredOn > today ? "" : measuredOn, heightCm, weightKg, ...(waistCm !== null && { waistCm }) }],
    adultConfirmed: draft.bornOn ? isBirthday(draft.bornOn, dayForAge) && isAdult(draft.bornOn, dayForAge) : draft.adult,
  };
}

export const toProfile = (draft: Draft, now: Instant): ProfileInput => ProfileInput.parse(requestOf(draft, now));

const FIELD_OF: Record<string, keyof Draft> = { language: "code", adultConfirmed: "bornOn", equipment: "kit", injuries: "hurts", date: "measuredOn" };

function messageFor(field: keyof Draft, draft: Draft, now: Instant): string {
  switch (field) {
    case "displayName": return "Enter your name, up to 40 characters.";
    case "timeZone": return "Choose another time zone.";
    case "bornOn":
      return isBirthday(draft.bornOn, localDate(now, "Pacific/Kiritimati")) ? "Maaya is only for people who are 18 or older." : "Enter your date of birth.";
    case "place": return "Use up to 60 characters.";
    case "heightCm": return draft.units.height === "ft" ? "Enter 4 ft to 7 ft 6 in." : "Enter 120 to 230 cm, with one decimal at most.";
    case "weightKg": return draft.units.weight === "lb" ? "Enter 67 to 551 lb." : "Enter 30 to 250 kg, with one decimal at most.";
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
    case "hurts": return "Choose an area, or “Nothing”.";
    default: return "Check this answer.";
  }
}

/** Turns the names of wrong request fields, such as "measurements.0.heightCm", into messages on the form. */
export function problemsOf(paths: string[], draft: Draft, now: Instant = new Date().toISOString()): Problems {
  const problems: Problems = {};
  for (const path of paths) {
    const parts = path.split(".");
    const name = parts[0] === "measurements" ? parts.at(-1)! : parts[0]!;
    const field = FIELD_OF[name] ?? (name as keyof Draft);
    if (field === "measuredOn" && draft.measuredOn === null) continue;   // it is today, and only the time zone is wrong
    if (field in draft) problems[field] = messageFor(field, draft, now);
  }
  return problems;
}

/** Answers that pass, for the steps that are not being checked. */
const COMPLETE: Draft = {
  ...emptyDraft("Asia/Kolkata"), displayName: "A", bornOn: "1990-01-01", heightCm: 165, weightKg: 65, experience: "new", kit: ["nothing"], goals: ["habit"], hurts: ["nothing"],
};

/** What is wrong in some fields. It uses the same schema as the server, so the two cannot differ. */
function check(fields: (keyof Draft)[], draft: Draft, now: Instant): Problems {
  // The fields of the other pages are not answered yet. The day of the person is needed for some of these.
  const own = Object.fromEntries(fields.map((field) => [field, draft[field]]));
  const result = ProfileInput.safeParse(requestOf({ ...COMPLETE, timeZone: draft.timeZone, ...own }, now));
  if (result.success) return {};
  const problems = problemsOf(result.error.issues.map((issue) => issue.path.join(".")), draft, now);
  return Object.fromEntries(Object.entries(problems).filter(([field]) => fields.includes(field as keyof Draft)));
}
export const checkStep = (step: number, draft: Draft, now: Instant): Problems => check(STEPS[step - 1] ?? [], draft, now);
export const checkPage = (page: number, draft: Draft, now: Instant): Problems => check(PAGES[page - 1] ?? [], draft, now);

/** The first page with something wrong, or null. */
export function firstWrong(draft: Draft, now: Instant): { page: number; problems: Problems } | null {
  for (let page = 1; page <= PAGES.length; page++) {
    const problems = checkPage(page, draft, now);
    if (Object.keys(problems).length > 0) return { page, problems };
  }
  return null;
}

export const pageOf = (problems: Problems): number | null => {
  const index = PAGES.findIndex((fields) => fields.some((field) => problems[field]));
  return index < 0 ? null : index + 1;
};
