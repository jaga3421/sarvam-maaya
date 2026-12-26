import { ProfileInput } from "@/contracts/profile";
import { localDate } from "@/domain/time";
import type { Equipment, Instant, Profile } from "@/domain/types";
import { type Draft, requestOf } from "../onboarding/draft";

/** What can be changed, each in a sheet of its own. */
export type Part = "name" | "body" | "food" | "experience" | "equipment" | "times" | "goals";

/** The step of the setup whose checks apply. */
export const STEP_OF: Record<Part, number> = { name: 1, body: 2, experience: 3, equipment: 4, times: 5, goals: 6, food: 6 };

const FIELDS: Record<Part, (keyof ProfileInput)[]> = {
  name: ["displayName", "language", "timeZone"], body: ["measurements"], food: ["food"], experience: ["experience"],
  equipment: ["equipment", "loadKg"], times: ["workoutTime", "callTime", "restDays", "weeklyGoal", "reminderMinutes"], goals: ["goals"],
};

/** The profile as the forms of the setup show it. */
export function draftOf(profile: Profile): Draft {
  const { language, equipment, loadKg, measurements, injuries, weeklyGoal, experience, food, goals } = profile;
  const { heightCm, weightKg, waistCm } = measurements.at(-1)!;
  const open = injuries.filter(({ cleared }) => !cleared).map(({ area }) => area);
  return {
    displayName: profile.displayName, code: language.code, mix: language.mix, timeZone: profile.timeZone, adult: true,
    heightCm, weightKg, waistCm: waistCm ?? null, experience, kit: equipment.length > 0 ? equipment : ["nothing"], loadKg: loadKg ?? null,
    workoutTime: profile.workoutTime, callTime: profile.callTime, restDays: profile.restDays, weeklyGoal, goalChosen: true,
    reminderMinutes: profile.reminderMinutes, goals, food, hurts: open.length > 0 ? open : ["nothing"], sent: [],
  };
}

/** The server gives the injuries their IDs back. */
const inputOf = ({ injuries, ...profile }: Profile): ProfileInput =>
  ({ ...profile, injuries: injuries.map(({ area, since, cleared, source, exerciseId }) => ({ area, since, cleared, source, ...(exerciseId && { exerciseId }) })) });

/** A newer measurement of today takes the place of the older one. */
function withMeasurement(profile: Profile, sent: unknown, now: Instant): unknown[] {
  const today = localDate(now, profile.timeZone);
  const [measurement] = sent as Profile["measurements"];
  const before = profile.measurements.filter(({ date }) => date < today);
  return [...before, { ...measurement, date: today }].slice(-50);
}

/**
 * `profile` with only this part of the draft. Give it the newest profile, so that what somebody changed or reported
 * elsewhere meanwhile stays.
 */
export function withPart(profile: Profile, part: Part, draft: Draft, now: Instant): ProfileInput {
  const sent = requestOf(draft, now);
  const next: Record<string, unknown> = { ...inputOf(profile) };
  for (const field of FIELDS[part]) {
    if (field in sent) next[field] = sent[field];
    else delete next[field];
  }
  if (part === "body") next.measurements = withMeasurement(profile, sent.measurements, now);
  return ProfileInput.parse(next);
}

export const withCleared = (profile: Profile, injuryId: string): ProfileInput =>
  inputOf({ ...profile, injuries: profile.injuries.map((injury) => (injury.id === injuryId ? { ...injury, cleared: true } : injury)) });

const RESISTANCE: Equipment[] = ["dumbbells", "band", "bottles_backpack"];
const canResist = ({ equipment }: Pick<Profile, "equipment">): boolean => RESISTANCE.some((item) => equipment.includes(item));
/** Whether the days with resistance have just gone from the plan. */
export const hasLostResistance = (before: Profile, after: Profile): boolean => canResist(before) && !canResist(after);
