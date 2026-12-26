import { addDays } from "@/domain/time";
import type { Call, Device, Id, Instant, LocalDate, Mistake, OwnPlan, SetResult, UserDoc, Workout } from "@/domain/types";

/** What `commit_user_doc` takes. A part that is absent stays as it is. */
export type Changes = Partial<Omit<UserDoc, "restUntil" | "ownPlan">> & { restUntil?: string | null; ownPlan?: OwnPlan | null;
  removedWorkouts?: Id[]; removedSets?: Id[]; removedCalls?: Id[]; removedDevices?: Id[] };

/** PostgreSQL refuses the NUL character and half an emoji. */
const cleanText = (text: string): string => text.replaceAll("\0", "").toWellFormed();

/** The same data as plain JSON, with only text that the database takes. */
export function clean<T>(value: T): T {
  const go = (part: unknown): unknown => {
    if (typeof part === "string") return cleanText(part);
    if (Array.isArray(part)) return part.map(go);
    if (typeof part !== "object" || part === null) return part;
    return Object.fromEntries(Object.entries(part).map(([key, inside]) => [cleanText(key), go(inside)]));
  };
  return go(JSON.parse(JSON.stringify(value))) as T;
}

/** Whether two values are the same JSON. The order of keys does not count, because the database changes it. */
export function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = Object.keys(left).filter((key) => left[key] !== undefined);
  return keys.length === Object.keys(right).filter((key) => right[key] !== undefined).length
    && keys.every((key) => right[key] !== undefined && isSame(left[key], right[key]));
}

/** Names the part and never its content. */
const wrong = (part: string) => new Error(`A change that the database cannot save: ${part}`);

type Fields<T> = Record<keyof Required<T>, true>;
/** Every field that has a column. A new field in the types does not compile until it is here: give it a column first. */
const DOC: Fields<UserDoc> = {
  schema: true, version: true, userId: true, kind: true, persona: true, createdAt: true, profile: true, consents: true, restUntil: true, ownPlan: true,
  workouts: true, sets: true, mistakes: true, calls: true, devices: true,
};
const WORKOUT: Fields<Workout> = {
  id: true, date: true, startAt: true, state: true, type: true, items: true, virtualPt: true, movedFrom: true, reason: true, log: true, createdAt: true,
  doneAt: true, ownDay: true,
};
const SET: Fields<SetResult> = {
  id: true, workoutId: true, exerciseId: true, variant: true, source: true, startedAt: true, endedAt: true, reps: true, holdSeconds: true, weightKg: true,
  perRep: true, faultyReps: true, focusFault: true, rulesVersion: true, quality: true,
};
const MISTAKE: Fields<Mistake> = {
  id: true, exerciseId: true, fault: true, state: true, firstSeenAt: true, lastSeenAt: true, timesRaised: true, baselineRate: true, latestRate: true,
  openedInWorkoutId: true, latestWorkoutId: true,
};
/** The sentence about the last workout has its column already. */
const CALL: Fields<Call> & { coachLine: true } = {
  id: true, workoutId: true, kind: true, dueAt: true, state: true, attempt: true, origin: true, engine: true, ringingAt: true, answeredAt: true,
  connectedAt: true, endedAt: true, endedBy: true, endReason: true, tokenHash: true, tokenExpiresAt: true, interactionId: true, outcome: true,
  replacedBy: true, mistakeId: true, coachLine: true, events: true,
};
const DEVICE: Fields<Device> = {
  id: true, endpoint: true, keys: true, platform: true, createdAt: true, lastOkAt: true, failures: true, lastStatus: true,
};

/** Throws for a field without a column. The database would leave it out and say nothing. */
export function checkFields(doc: UserDoc): void {
  const check = (name: string, items: object[], fields: object) => {
    for (const item of items) for (const field of Object.keys(item)) if (!Object.hasOwn(fields, field)) throw wrong(`${name}.${field}`);
  };
  check("doc", [doc], DOC);
  check("workouts", doc.workouts, WORKOUT);
  check("sets", doc.sets, SET);
  check("mistakes", doc.mistakes, MISTAKE);
  check("calls", doc.calls, CALL);
  check("devices", doc.devices, DEVICE);
}

/** New items, and items that differ from the one with the same ID. They go in whole. */
function changed<T extends { id: Id }>(before: T[], after: T[]): T[] {
  const known = new Map(before.map((item) => [item.id, item]));
  return after.filter((item) => !isSame(known.get(item.id), item));
}

function goneFrom<T extends { id: Id }>(before: T[], after: T[]): T[] {
  const left = new Set(after.map(({ id }) => id));
  return before.filter(({ id }) => !left.has(id));
}
const idsOf = (items: { id: Id }[]): Id[] => items.map(({ id }) => id);

/** The app removes nothing younger than a week. A day less here, because it goes by the date where the person lives. */
const KEPT_DAYS = 6;

/**
 * Only what differs. Our rules remove only what is old, or a typed set of an open workout, and of a saved set they change
 * nothing but take away its reps. Anything else is a bug and stops the save.
 */
export function diff(before: UserDoc, after: UserDoc, now: Instant): Changes {
  for (const part of ["schema", "kind", "persona", "createdAt"] as const) if (before[part] !== after[part]) throw wrong(part);
  const oldest = addDays(now.slice(0, 10), -KEPT_DAYS);
  const isOld = (day: LocalDate) => day < oldest;
  const gone = {
    workouts: goneFrom(before.workouts, after.workouts), sets: goneFrom(before.sets, after.sets), calls: goneFrom(before.calls, after.calls),
  };
  if (goneFrom(before.mistakes, after.mistakes).length > 0) throw wrong("mistakes");
  // One that was still open can go too: the same save has closed it.
  if (gone.workouts.some(({ date }) => !isOld(date))) throw wrong("workouts");
  if (gone.calls.some(({ endedAt, dueAt }) => !isOld((endedAt ?? dueAt).slice(0, 10)))) throw wrong("calls");
  const workoutOf = new Map(before.workouts.map((workout) => [workout.id, workout]));
  const mayGo = (set: UserDoc["sets"][number]) => {
    const workout = workoutOf.get(set.workoutId);
    return !workout || isOld(workout.date) || (set.source === "typed" && workout.state === "in_progress");
  };
  if (!gone.sets.every(mayGo)) throw wrong("sets");
  const sets = changed(before.sets, after.sets);
  const known = new Map(before.sets.map((set) => [set.id, set]));
  if (sets.some((set) => known.has(set.id) && !isSame({ ...known.get(set.id), perRep: [] }, set))) throw wrong("sets");

  const lists = {
    workouts: changed(before.workouts, after.workouts), sets, mistakes: changed(before.mistakes, after.mistakes),
    calls: changed(before.calls, after.calls), devices: changed(before.devices, after.devices),
    removedWorkouts: idsOf(gone.workouts), removedSets: idsOf(gone.sets), removedCalls: idsOf(gone.calls),
    removedDevices: idsOf(goneFrom(before.devices, after.devices)),
  };
  return {
    ...(!isSame(before.profile, after.profile) && { profile: after.profile }),
    ...(!isSame(before.consents, after.consents) && { consents: after.consents }),
    ...(before.restUntil !== after.restUntil && { restUntil: after.restUntil ?? null }),
    ...(!isSame(before.ownPlan, after.ownPlan) && { ownPlan: after.ownPlan ?? null }),
    ...(Object.fromEntries(Object.entries(lists).filter(([, items]) => items.length > 0)) as Partial<typeof lists>),
  };
}
