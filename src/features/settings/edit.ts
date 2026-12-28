import { ProfileInput } from "@/contracts/profile";
import { localDate } from "@/domain/time";
import type { BodyArea, Equipment, Instant, Measurement, Profile } from "@/domain/types";
import { NOT_READ } from "../onboarding/body";
import { type Draft, requestOf } from "../onboarding/draft";

/** What can be changed, each in a sheet of its own. */
export type Part = "name" | "body" | "food" | "experience" | "equipment" | "times" | "goals";

/** The step of the setup whose checks apply. */
export const STEP_OF: Record<Part, number> = { name: 1, body: 2, experience: 3, equipment: 4, times: 5, goals: 6, food: 6 };

const FIELDS: Record<Part, (keyof ProfileInput)[]> = {
  name: ["displayName", "bornOn", "place", "language", "timeZone"], body: ["measurements", "units"], food: ["food"], experience: ["experience"],
  equipment: ["equipment", "loadKg"], times: ["workoutTime", "callTime", "restDays", "weeklyGoal", "reminderMinutes", "callAfterMinutes", "handsFree"], goals: ["goals"],
};

/** What an old profile does not have. The form shows a usual value, which is not an answer. */
const NEWER = ["place", "units", "callAfterMinutes"] as const satisfies (keyof ProfileInput)[];

/** The profile as the forms of the setup show it. */
export function draftOf(profile: Profile): Draft {
  const { language, equipment, loadKg, measurements, injuries, weeklyGoal, experience, food, goals } = profile;
  const { heightCm = null, weightKg = null, waistCm = null } = measurements.at(-1) ?? {};
  const open = injuries.filter(({ cleared }) => !cleared).map(({ area }) => area);
  return {
    displayName: profile.displayName, code: language.code, mix: language.mix, timeZone: profile.timeZone,
    bornOn: profile.bornOn ?? "", place: profile.place ?? "", adult: profile.bornOn === undefined, units: profile.units ?? { height: "cm", weight: "kg" }, skipsBody: false,
    heightCm, weightKg, waistCm, ...NOT_READ, experience, kit: equipment.length > 0 ? equipment : ["nothing"], loadKg: loadKg ?? null,
    workoutTime: profile.workoutTime, callTime: profile.callTime, callChosen: true, restDays: profile.restDays, weeklyGoal, goalChosen: true,
    callAfterMinutes: profile.callAfterMinutes ?? 60, handsFree: profile.handsFree ?? null, hasPlan: null,
    reminderMinutes: profile.reminderMinutes, goals, food, hurts: open.length > 0 ? open : ["nothing"], sent: [],
  };
}

/** The server gives the injuries their IDs back. */
const inputOf = ({ injuries, ...profile }: Profile): ProfileInput =>
  ({ ...profile, injuries: injuries.map(({ area, since, cleared, source, exerciseId }) => ({ area, since, cleared, source, ...(exerciseId && { exerciseId }) })) });

/** As many as the server takes. */
const MOST = 50;

/** One for each day, in order. The new one takes the place of the one from the same day. */
function withMeasurement(profile: Profile, sent: unknown, { measuredOn }: Draft, now: Instant): unknown[] {
  const today = localDate(now, profile.timeZone);
  const added = { ...(sent as [Measurement])[0], date: measuredOn || today };
  const others = profile.measurements.filter(({ date }) => date <= today && date !== added.date);
  // The oldest one goes when there are too many, but never the one that somebody has just entered.
  return [...others.slice(-(MOST - 1)), added].toSorted((a, b) => a.date.localeCompare(b.date));
}

/** The numbers that would be lost, when the form names a day. Typing new ones for today asks nothing. */
export const replacedBy = (profile: Profile, { measuredOn, heightCm, weightKg, waistCm }: Draft): Measurement | null =>
  profile.measurements.find((old) =>
    old.date === measuredOn && (old.heightCm !== heightCm || old.weightKg !== weightKg || (old.waistCm ?? null) !== waistCm)) ?? null;

const BODY = ["heightCm", "weightKg", "waistCm", "measuredOn"] as const;

/**
 * `profile` with only this part of the draft. Give it the newest profile, so that what somebody changed or reported
 * elsewhere meanwhile stays.
 */
export function withPart(profile: Profile, part: Part, draft: Draft, now: Instant): ProfileInput {
  const sent = requestOf(draft, now);
  const start = draftOf(profile);
  const before = requestOf(start, now);
  const next: Record<string, unknown> = { ...inputOf(profile) };
  for (const field of FIELDS[part]) {
    if (field in sent) next[field] = sent[field];
    else delete next[field];
  }
  for (const field of NEWER) if (profile[field] === undefined && JSON.stringify(sent[field]) === JSON.stringify(before[field])) delete next[field];
  // Another unit alone is no new measurement.
  const isOnlyUnit = JSON.stringify(sent.units) !== JSON.stringify(before.units) && BODY.every((field) => draft[field] === start[field]);
  if (part === "body") next.measurements = isOnlyUnit ? inputOf(profile).measurements : withMeasurement(profile, sent.measurements, draft, now);
  return ProfileInput.parse(next);
}

/** What is only right together, so it is sent together. */
const TOGETHER: (keyof ProfileInput)[][] = [
  ["bornOn", "adultConfirmed"], ["equipment", "loadKg"], ["workoutTime", "callTime"], ["restDays", "weeklyGoal"],
  ...(["displayName", "place", "units", "timeZone", "language", "experience", "goals", "food", "reminderMinutes", "callAfterMinutes", "handsFree"] as const).map((field) => [field]),
];

/**
 * `profile` after the setup was gone through once more. `starts` is what the pages showed first, and what was sent from
 * here before: only what differs from one of them was changed here, so what came from elsewhere meanwhile, and the
 * history, stay.
 */
export function withAgain(profile: Profile, starts: Draft[], draft: Draft, now: Instant): ProfileInput {
  const sent = requestOf(draft, now);
  const before = starts.map((start) => requestOf(start, now));
  const old = inputOf(profile);
  const isMeasured = !draft.skipsBody && starts.some((start) => BODY.some((field) => draft[field] !== start[field]));
  const isNew = (area: BodyArea) => starts.some(({ hurts }) => !hurts.includes(area)) && !profile.injuries.some((injury) => injury.area === area && !injury.cleared);
  const added = draft.hurts.filter((area) => area !== "nothing").filter(isNew);
  const isGone = (area: BodyArea) => !draft.hurts.includes(area) && starts.some(({ hurts }) => hurts.includes(area));
  const next: Record<string, unknown> = {
    ...old,
    measurements: isMeasured ? withMeasurement(profile, sent.measurements, draft, now) : old.measurements,
    injuries: [
      ...old.injuries.map((injury) => (isGone(injury.area) ? { ...injury, cleared: true } : injury)),
      ...added.map((area) => ({ area, since: localDate(now, draft.timeZone), cleared: false, source: "setup" })),
    ],
  };
  for (const fields of TOGETHER) {
    if (!before.some((start) => fields.some((field) => JSON.stringify(sent[field]) !== JSON.stringify(start[field])))) continue;
    for (const field of fields) {
      if (field in sent) next[field] = sent[field];
      else delete next[field];
    }
  }
  return ProfileInput.parse(next);
}

export const withCleared = (profile: Profile, injuryId: string): ProfileInput =>
  inputOf({ ...profile, injuries: profile.injuries.map((injury) => (injury.id === injuryId ? { ...injury, cleared: true } : injury)) });

const RESISTANCE: Equipment[] = ["dumbbells", "band", "bottles_backpack"];
const canResist = ({ equipment }: Pick<Profile, "equipment">): boolean => RESISTANCE.some((item) => equipment.includes(item));
/** Whether the days with resistance have just gone from the plan. */
export const hasLostResistance = (before: Profile, after: Profile): boolean => canResist(before) && !canResist(after);
