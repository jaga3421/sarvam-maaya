import type { StepperValue } from "@/components/ui/Stepper";
import { ProfileInput } from "@/contracts/profile";
import { isAdult, isBirthday } from "@/domain/age";
import type { FormFields } from "@/domain/form-fields";
import { hasOwnWeights } from "@/domain/library/owned";
import { goalOf } from "@/domain/progress";
import { localDate } from "@/domain/time";
import type {
  BodyArea, Equipment, Experience, FoodPreference, Goal, Instant, LanguageCode, LocalDate, LocalTime, Profile, Weekday,
} from "@/domain/types";
import { EXTRA_FIELDS, SIZES, TESTS, inchesOf } from "@/domain/library/sizes";
import { type Body, NO_EXTRAS, NOT_READ, SPOKEN, typeIn } from "./body";

/** What is on the screen, also while it is not complete or not right yet. */
export interface Draft extends Body {
  displayName: string; code: LanguageCode; mix: boolean; timeZone: string;
  bornOn: LocalDate | "";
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
  /** What the profile had, so that its number of workouts a week stays until the rest days change. Missing in the first setup. */
  saved?: Pick<Profile, "restDays" | "weeklyGoal">;
  /** Whether the person set the time of the call. If not, it follows the workout time. */
  callChosen: boolean;
  callAfterMinutes: NonNullable<Profile["callAfterMinutes"]>;
  /** Null means not answered, which is fine. */
  handsFree: boolean | null;
  /** Whether they have a plan on paper. Only the last page needs it. */
  hasPlan: boolean | null;
  reminderMinutes: 15 | 30;
  goals: Goal[]; food: FoodPreference;
  hurts: (BodyArea | "nothing")[];
  /** The areas that were sent already, before the plan was accepted. The server closes one only when it is told to. */
  sent: { area: BodyArea; since: LocalDate }[];
}
export type Problems = Partial<Record<keyof Draft, string>>;

/** The pages of the setup. The last one comes after saving. */
export const PAGE = { about: 1, body: 2, cards: 3, training: 4, times: 5, last: 6 } as const;
/** Minutes before the workout: where the call starts, and the latest that is allowed. */
const CALL_BEFORE = { usual: 30, least: 15 };

/** The fields that belong together. Settings shows some of them alone, each with the number of its group, from 1 on. */
const STEPS: (keyof Draft)[][] = [
  ["displayName", "code", "mix", "timeZone", "bornOn", "adult"],
  ["heightCm", "weightKg", ...EXTRA_FIELDS, "measuredOn", "units", "skipsBody"],
  ["experience"],
  ["kit", "loadKg"],
  ["workoutTime", "callTime", "restDays", "reminderMinutes", "callAfterMinutes", "handsFree"],
  ["goals", "food"],
  ["hurts"],
];
/** The fields of each page. The time zone comes from the device, so it is only shown when it does not hold. */
const PAGES: (keyof Draft)[][] = [
  ["displayName", "bornOn", "adult"], STEPS[1]!, [], ["code", "mix", "timeZone", "experience", "kit", "loadKg", "goals", "food", "hurts"], STEPS[4]!,
];

/** Height and weight start empty: the weight decides which moves are safe, so it is never a guess of ours. */
export const emptyDraft = (timeZone: string): Draft => ({
  displayName: "", code: "en", mix: false, timeZone, bornOn: "", adult: false, units: { height: "cm", weight: "kg" }, skipsBody: false,
  heightCm: null, weightKg: null, ...NO_EXTRAS, ...NOT_READ,
  experience: null, kit: [], loadKg: null,
  workoutTime: "19:00", callTime: "18:30", callChosen: false, callAfterMinutes: 60, handsFree: null, hasPlan: null, restDays: [7], reminderMinutes: 30,
  goals: [], food: "none", hurts: [], sent: [],
});

export const hasWeights = ({ kit }: Pick<Draft, "kit">): boolean => hasOwnWeights(kit);
/** Workouts in a week: the saved number while the rest days are the saved ones, else one on every day that is no rest day. */
export const workoutsIn = ({ restDays, saved }: Pick<Draft, "restDays" | "saved">): number =>
  (saved && restDays.length === saved.restDays.length && restDays.every((day) => saved.restDays.includes(day)) ? goalOf(saved) : Math.max(1, 7 - restDays.length));

const minutesIn = (time: LocalTime): number | null => (/^\d{2}:\d{2}$/.test(time) ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : null);

/** A new workout time. The call moves with it until somebody sets its time. It stays on the same day. */
export function withWorkoutTime(draft: Draft, workoutTime: LocalTime): Partial<Draft> {
  const start = minutesIn(workoutTime);
  if (draft.callChosen || start === null) return { workoutTime };
  const call = Math.max(0, start - CALL_BEFORE.usual);
  return { workoutTime, callTime: [Math.floor(call / 60), call % 60].map((part) => String(part).padStart(2, "0")).join(":") };
}

/** Right after midnight no earlier time is left on that day. Then the server calls 15 minutes before. */
function callsTooLate({ workoutTime, callTime }: Draft): boolean {
  const [start, call] = [minutesIn(workoutTime), minutesIn(callTime)];
  return start !== null && call !== null && start >= CALL_BEFORE.least && call > start - CALL_BEFORE.least;
}

/** "nothing" and the other answers exclude each other. */
export function pick<T extends string>(before: (T | "nothing")[], after: (T | "nothing")[]): (T | "nothing")[] {
  if (after.includes("nothing") && !before.includes("nothing")) return ["nothing"];
  return after.filter((item) => item !== "nothing");
}

/**
 * What somebody said, on top of what the form has. It counts as typed, so a photo does not replace it. Equipment and
 * places that hurt are added to what is chosen: only a tap takes one away.
 */
export function applyFields(draft: Draft, fields: FormFields): Partial<Draft> {
  const { displayName, bornOn, units, language, experience, equipment, loadKg, goals, food, hurts, workoutTime, callTime, restDays, callAfterMinutes, hasPlan } = fields;
  let body: Draft = draft;
  for (const field of SPOKEN) if (fields[field] !== undefined) body = { ...body, ...typeIn(body, field, fields[field]) };
  const added = <T extends string>(chosen: (T | "nothing")[], said: T[] | "nothing"): (T | "nothing")[] => {
    const known = chosen.filter((item) => item !== "nothing");
    return said !== "nothing" ? [...new Set([...known, ...said])] : known.length > 0 ? known : ["nothing"];
  };
  return {
    ...(displayName !== undefined && { displayName }), ...(bornOn !== undefined && { bornOn }),
    ...(body !== draft && { heightCm: body.heightCm, weightKg: body.weightKg, waistCm: body.waistCm, typed: body.typed, fromPhoto: body.fromPhoto }),
    ...(units && { units: { ...draft.units, ...units } }),
    ...(language && { code: language.code, mix: language.mix }), ...(experience && { experience }), ...(equipment && { kit: added(draft.kit, equipment) }),
    ...(loadKg !== undefined && { loadKg }), ...(goals && { goals }), ...(food && { food }), ...(hurts && { hurts: added(draft.hurts, hurts) }),
    ...(workoutTime && withWorkoutTime(draft, workoutTime)), ...(callTime && { callTime, callChosen: true }), ...(callAfterMinutes && { callAfterMinutes }),
    ...(hasPlan !== undefined && { hasPlan }), ...(restDays && { restDays }),
  };
}

/** The fields that can be seen on the page with what was said, for the words about it. */
export function seenFields(draft: Draft, fields: FormFields): FormFields {
  const next = { ...draft, ...applyFields(draft, fields) };
  // Old answers of the reader can still name the hands-free help, which is gone.
  const isHidden = (name: string) => name === "handsFree" || (name === "loadKg" && !hasWeights(next))
    || (name === "equipment" && fields.equipment === "nothing" && !next.kit.includes("nothing"))
    || (name === "hurts" && fields.hurts === "nothing" && !next.hurts.includes("nothing"));
  return Object.fromEntries(Object.entries(fields).filter(([name]) => !isHidden(name)));
}

/** "Skip to next": leaves out what is empty or wrong, and keeps numbers that are right. */
export function skipBody(draft: Draft, now: Instant): Partial<Draft> {
  const isRight = (changes: Partial<Draft>) => Object.keys(checkPage(PAGE.body, { ...draft, skipsBody: false, ...changes }, now)).length === 0;
  if (isRight({})) return { skipsBody: false };
  const wrong = checkPage(PAGE.body, { ...draft, skipsBody: false }, now);
  const noWrong: Partial<Draft> = Object.fromEntries(EXTRA_FIELDS.filter((field) => wrong[field]).map((field) => [field, null]));
  const kept = [noWrong, { measuredOn: null }, { ...noWrong, measuredOn: null }].find(isRight);
  return kept ? { ...kept, skipsBody: false } : { skipsBody: true };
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
  const { code, mix, heightCm, weightKg, measuredOn, loadKg, kit, hurts, sent } = draft;
  let today = "";
  try {
    today = localDate(now, draft.timeZone);
  } catch {
    // An unknown time zone. The check reports it.
  }
  const dayForAge = today || localDate(now, "UTC");
  return {
    displayName: draft.displayName, ...(draft.bornOn && { bornOn: draft.bornOn }), units: draft.units, timeZone: draft.timeZone, language: { code, mix: mix && code !== "en" },
    experience: draft.experience,
    equipment: kit.length > 0 ? kit.filter((item) => item !== "nothing") : undefined,
    ...(hasWeights(draft) && loadKg !== null && { loadKg }),
    workoutTime: draft.workoutTime, callTime: draft.callTime, restDays: draft.restDays, weeklyGoal: workoutsIn(draft),
    goals: draft.goals, food: draft.food, reminderMinutes: draft.reminderMinutes,
    callAfterMinutes: draft.callAfterMinutes, ...(draft.handsFree !== null && { handsFree: draft.handsFree }),
    injuries: hurts.length > 0
      ? [
        ...hurting(draft, today).map((injury) => ({ ...injury, cleared: false, source: "setup" })),
        ...sent.filter(({ area }) => !hurts.includes(area)).map((injury) => ({ ...injury, cleared: true, source: "setup" })),
      ]
      : undefined,
    // A day that is still to come is left out, so that the check reports it.
    measurements: draft.skipsBody ? [] : [{ date: measuredOn === null ? today : measuredOn > today ? "" : measuredOn, heightCm, weightKg, ...Object.fromEntries(EXTRA_FIELDS.flatMap((field) => (draft[field] === null ? [] : [[field, draft[field]]]))) }],
    adultConfirmed: draft.bornOn ? isBirthday(draft.bornOn, dayForAge) && isAdult(draft.bornOn, dayForAge) : draft.adult,
  };
}

export const toProfile = (draft: Draft, now: Instant): ProfileInput => ProfileInput.parse(requestOf(draft, now));

const FIELD_OF: Record<string, keyof Draft> = { language: "code", adultConfirmed: "bornOn", equipment: "kit", injuries: "hurts", date: "measuredOn" };

function messageFor(field: keyof Draft, draft: Draft, now: Instant): string {
  const size = SIZES.find((one) => one.field === field);
  if (size) {
    const isInches = draft.units.size === "in";
    const [least, most] = isInches ? size.range.map(inchesOf) : size.range;
    return `Enter ${least} to ${most} ${isInches ? "inches" : "cm"}, or leave it empty.`;
  }
  const test = TESTS.find((one) => one.field === field);
  if (test) return `Enter a whole number from ${test.range[0]} to ${test.range[1]}, or leave it empty.`;
  switch (field) {
    case "displayName": return "Enter your name, up to 40 characters.";
    case "timeZone": return "Choose another time zone.";
    case "bornOn":
      if (isBirthday(draft.bornOn, "9999-12-31") && draft.bornOn > localDate(now, "Pacific/Kiritimati")) return "This date is still to come. Please check it.";
      return isBirthday(draft.bornOn, localDate(now, "Pacific/Kiritimati")) ? "Maaya is only for people who are 18 or older." : "Enter your date of birth.";
    case "heightCm": return draft.units.height === "ft" ? "Enter 4 ft to 7 ft 6 in." : "Enter 120 to 230 cm, with one decimal at most.";
    case "weightKg": return draft.units.weight === "lb" ? "Enter 67 to 551 lb." : "Enter 30 to 250 kg, with one decimal at most.";
    case "measuredOn": return "Choose the day, up to today.";
    case "experience": return "Choose the closest one.";
    case "kit": return "Choose what you have, or “Nothing”.";
    case "loadKg": return "Enter 0.5 to 30 kg, or leave it empty.";
    case "workoutTime": case "callTime": return "Choose a time.";
    case "restDays": return "Keep at least one day for training.";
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
/** `saved` is what the pages showed first when the setup is gone through once more. Times that are saved already may stay. */
export const checkPage = (page: number, draft: Draft, now: Instant, saved?: Draft): Problems => ({
  ...(page === PAGE.times && callsTooLate(draft) && !(saved?.workoutTime === draft.workoutTime && saved.callTime === draft.callTime) && { callTime: `At least ${CALL_BEFORE.least} minutes before.` }),
  ...check(PAGES[page - 1] ?? [], draft, now),
});

/** What a page cannot do without, and how to say it. The times are filled in from the start. */
const NEEDS: Partial<Record<number, { field: keyof Draft; name: string; ask: string }[]>> = {
  [PAGE.about]: [
    { field: "displayName", name: "Name", ask: "Tell me your name." },
    { field: "bornOn", name: "Date of birth", ask: "Now tell me when you were born: day, month and year." },
  ],
  [PAGE.body]: [
    { field: "heightCm", name: "Height", ask: "Tell me how tall you are." },
    { field: "weightKg", name: "Weight", ask: "Now tell me how much you weigh." },
  ],
  [PAGE.training]: [
    { field: "experience", name: "Experience", ask: "Say “I am new to this”, or how much you have trained." },
    { field: "kit", name: "Equipment", ask: "Say what you have, such as “a mat and dumbbells”." },
    { field: "goals", name: "Goal", ask: "Say what you want, such as “I want to get stronger”." },
    { field: "hurts", name: "Pain", ask: "Say “nothing hurts”, or what hurts." },
  ],
};
/** What the page needs, and whether nothing on it is wrong, so that one can go on. */
export function needsOf(page: number, draft: Draft, now: Instant, saved?: Draft): { needs: { name: string; ask: string; isDone: boolean }[]; canGoOn: boolean } {
  const problems = checkPage(page, { ...draft, skipsBody: false }, now, saved);
  return { needs: (NEEDS[page] ?? []).map(({ field, name, ask }) => ({ name, ask, isDone: !problems[field] })), canGoOn: Object.keys(problems).length === 0 };
}

/** The first page with something wrong, or null. */
export function firstWrong(draft: Draft, now: Instant, saved?: Draft): { page: number; problems: Problems } | null {
  for (let page = 1; page <= PAGES.length; page++) {
    const problems = checkPage(page, draft, now, saved);
    if (Object.keys(problems).length > 0) return { page, problems };
  }
  return null;
}

export const pageOf = (problems: Problems): number | null => {
  const index = PAGES.findIndex((fields) => fields.some((field) => problems[field]));
  return index < 0 ? null : index + 1;
};
