import type { CallCard, DayPlan, HomeView, LiveView, MoveView, WorkoutCard, WorkoutView } from "@/contracts/calls";
import type { ProfileView } from "@/contracts/profile";
import { currentWorkout, isResting, toTell } from "@/domain/calls";
import { dayName, isShortCall } from "@/domain/demo";
import { DomainError } from "@/domain/errors";
import { saidMoves } from "@/domain/facts";
import { EXERCISES } from "@/domain/library/exercises";
import { FAULTS } from "@/domain/library/faults";
import { howTo } from "@/domain/library/how-to";
import { LANGUAGE_NAMES } from "@/domain/library/names";
import { hasOwn, isLive, OWN, ownFault, ownMove, type OwnTexts } from "@/domain/library/own-language";
import { LIMITS } from "@/domain/limits";
import { waitsForConfirm } from "@/domain/log";
import { currentMistake, sessionOf } from "@/domain/mistakes";
import { leftOut, leftOutOfOwn } from "@/domain/plan";
import { insight, streak, weekOf } from "@/domain/progress";
import { endedForPain } from "@/domain/rest";
import { capitalise } from "@/domain/text";
import { addDays, addSeconds, localDate, sayWhen } from "@/domain/time";
import type { Call, Id, Instant, LocalDate, Mistake, PlannedMove, Profile, UserDoc, Workout } from "@/domain/types";

const UPCOMING = 6;

export function needProfile(doc: UserDoc): Profile {
  if (!doc.profile) throw new DomainError("PROFILE_NEEDED");
  return doc.profile;
}

const moveOf = (id: string) => EXERCISES.find((move) => move.id === id);

function nameOf({ exerciseId, variant }: PlannedMove): string {
  const name = moveOf(exerciseId)?.name ?? exerciseId;
  return variant && variant !== "full" ? capitalise(`${variant} ${name.toLowerCase()}`) : name;
}

const targetOf = ({ sets, reps, holdSeconds, eachSide }: PlannedMove): string =>
  `${sets} × ${reps ?? `${holdSeconds} s`}${eachSide ? " each side" : ""}`;

function workoutCard(doc: UserDoc, workout: Workout, profile: Profile, now: Instant): WorkoutCard {
  const { id, date, startAt, state, type, items, ownDay } = workout;
  const name = dayName(doc, workout);
  return {
    id, date, startAt, when: sayWhen(startAt, now, profile.timeZone), state, type,
    ...(name && { name }), ...(ownDay !== undefined && { isOwn: true }),
    moves: items.map((item) => ({ name: nameOf(item), target: targetOf(item) })),
  };
}

/** What we have in the language of the person. Null for English and for a language without translations. */
const ownOf = ({ language: { code } }: Profile): OwnTexts | null => (hasOwn(code) ? OWN[code] : null);

function moveView(item: PlannedMove, profile: Profile): MoveView {
  const words = howTo(item, profile.equipment);
  const texts = ownOf(profile);
  const own = words && texts && ownMove(words, texts);
  // The camera arrives in handoff 3. Until then nothing is "available".
  return {
    ...item, name: nameOf(item), steps: words?.steps ?? [], cue: words?.cue ?? "", ...(own && { own }),
    formCheck: profile.experience === "regular" ? "off" : "not_yet",
  };
}

function focusOf({ exerciseId, fault, state, latestRate, latestWorkoutId }: Mistake, doc: UserDoc, texts: OwnTexts | null): WorkoutView["focus"] {
  const { reps, faulty } = sessionOf(doc.sets, latestWorkoutId, exerciseId);
  const { cue, point } = FAULTS[fault];
  const own = texts && ownFault(fault, faulty(fault), reps, texts);
  return { exerciseId, fault, cue, point: point(faulty(fault), reps), state, rate: latestRate, ...(own && { own }) };
}

export function workoutView(doc: UserDoc, workoutId: Id, now: Instant): WorkoutView {
  const profile = needProfile(doc);
  const workout = doc.workouts.find((item) => item.id === workoutId);
  if (!workout) throw new DomainError("NOT_FOUND");
  const mistake = currentMistake(doc, workout.items.map((item) => item.exerciseId));
  const { code } = profile.language;
  const own = ownOf(profile);
  return {
    ...workoutCard(doc, workout, profile, now),
    ...(own && { ownLanguage: { code, name: LANGUAGE_NAMES[code], isChecked: own.isChecked } }),
    ...(isLive(code) && { ownLanguage: { code, name: LANGUAGE_NAMES[code], isChecked: false, isLive: true as const } }),
    items: workout.items.map((item) => moveView(item, profile)),
    virtualPt: workout.virtualPt,
    ...(mistake && { focus: focusOf(mistake, doc, own) }),
    restSeconds: profile.experience === "regular" ? LIMITS.restSecondsRegular : LIMITS.restSeconds,
    ...(workout.reason && { reason: workout.reason }),
    sets: doc.sets.filter((set) => set.workoutId === workoutId)
      .map(({ id, exerciseId, source, reps, holdSeconds, weightKg, faultyReps }) => ({ id, exerciseId, source, reps, holdSeconds, weightKg, faultyReps })),
    leftOut: leftOutOfOwn(doc, profile, workout) ?? leftOut(profile, workout.type),
  };
}

export function callCard(doc: UserDoc, call: Call, now: Instant): CallCard | null {
  const workout = currentWorkout(doc, call.workoutId);
  if (!workout) return null;
  const { id, kind, state, engine, ringingAt, outcome } = call;
  const pain = outcome?.pain && (outcome.pain.urgent ? isResting(doc, now) : state === "in_call") ? outcome.pain : null;
  return {
    id, kind, state, ...(engine && { engine }), workout: workoutCard(doc, workout, needProfile(doc), now),
    ...(state === "ringing" && ringingAt && { ringEndsAt: addSeconds(ringingAt, LIMITS.ringSeconds) }),
    ...(pain && { pain }),
  };
}

/** The call that rings or runs. The rules allow one at a time. */
export const activeCall = (doc: UserDoc): Call | undefined =>
  doc.calls.find((call) => call.state === "in_call") ?? doc.calls.find((call) => call.state === "ringing");

/** The call in which the coach heard of something urgent, while the rest lasts. The person may have left it by then. */
export const urgentCallId = (doc: UserDoc, now: Instant): Id | null =>
  (isResting(doc, now) && doc.calls.findLast(({ outcome }) =>
    outcome?.pain?.urgent && outcome.source !== "taps")?.id) || null;

/** Open workouts, soonest first. One left open from last night comes before today's. */
const activeWorkouts = (doc: UserDoc): Workout[] =>
  doc.workouts.filter((workout) => ["planned", "confirmed", "in_progress"].includes(workout.state))
    .sort((a, b) => a.startAt.localeCompare(b.startAt));

/** The last ring, if nobody answered it, it was today, and its workout is still waiting or done. */
function missedCall(doc: UserDoc, now: Instant, timeZone: string): string | null {
  const last = doc.calls.filter((call) => call.ringingAt).toSorted((a, b) => a.ringingAt!.localeCompare(b.ringingAt!)).at(-1);
  if (last?.state !== "missed" || localDate(last.ringingAt!, timeZone) !== localDate(now, timeZone)) return null;
  const workout = currentWorkout(doc, last.workoutId);
  const matters = last.kind === "post_workout" || activeWorkouts(doc).some((item) => item.id === workout?.id);
  return matters ? sayWhen(last.ringingAt!, now, timeZone) : null;
}

const restOf = (doc: UserDoc, { timeZone }: Profile, now: Instant): string | null =>
  isResting(doc, now) ? sayWhen(doc.restUntil!, now, timeZone) : null;

/** The workout of yesterday that home asks about. */
const unconfirmed = (doc: UserDoc, now: Instant): Workout | undefined => doc.workouts.findLast((workout) => waitsForConfirm(doc, workout, now));

export function homeView(doc: UserDoc, now: Instant): HomeView {
  const profile = needProfile(doc);
  const [next, ...later] = activeWorkouts(doc).map((workout) => workoutCard(doc, workout, profile, now));
  const call = activeCall(doc);
  const today = localDate(now, profile.timeZone);
  const short = doc.workouts.findLast((workout) => workout.date === today && isShortCall(doc, workout));
  const past = unconfirmed(doc, now);
  const emptyDay = (date: LocalDate): DayPlan => ({ date, mark: "none", workout: null });
  return {
    serverNow: now, timeZone: profile.timeZone, displayName: profile.displayName, demo: doc.kind === "sample",
    next: next ?? null, upcoming: later.slice(0, UPCOMING),
    ...(short && { shortCall: { name: dayName(doc, short) ?? "Your workout", logged: saidMoves(short).map(({ name, amounts }) => ({ name: capitalise(name), amounts })) } }),
    ...(toTell(doc, now) && !isResting(doc, now) && { canTell: true as const }),
    streak: streak(doc.workouts), week: weekOf(doc.workouts, profile, now, (workout) => endedForPain(doc, workout)), insight: insight(doc),
    // Not worked out yet.
    days: [], plan: { today: emptyDay(today), tomorrow: emptyDay(addDays(today, 1)) }, callTimes: { before: null, after: null },
    tourSeen: profile.tourSeen ?? false,
    toConfirm: past ? { id: past.id, hasSets: past.state === "done" } : null,
    restUntil: restOf(doc, profile, now),
    hasInjury: profile.injuries.some((injury) => !injury.cleared),
    missedCall: missedCall(doc, now, profile.timeZone),
    activeCall: call ? callCard(doc, call, now) : null,
    pushReady: doc.devices.length > 0, callsConsent: doc.consents.calls?.granted ?? false,
  };
}

/**
 * What /app/live shows. The address may name a call, but only one can ring or run, so a name that is closed or
 * unknown changes nothing.
 */
export function liveView(doc: UserDoc, now: Instant): LiveView {
  const profile = needProfile(doc);
  const call = activeCall(doc);
  const card = call ? callCard(doc, call, now) : null;
  const restUntil = restOf(doc, profile, now);
  const past = unconfirmed(doc, now);
  const toConfirm = past ? workoutView(doc, past.id, now) : null;
  if (card) {
    return { call: card, workout: workoutView(doc, card.workout.id, now), show: card.state === "ringing" ? "incoming" : "call", restUntil, toConfirm };
  }
  const today = localDate(now, profile.timeZone);
  const workout = activeWorkouts(doc).find((item) => item.date <= today);
  return { call: null, workout: workout ? workoutView(doc, workout.id, now) : null, show: workout ? "workout" : "idle", restUntil, toConfirm };
}

export const profileView = ({ profile, consents, kind, devices, ownPlan }: UserDoc): ProfileView => ({
  profile, consents, kind, ...(ownPlan && { ownPlan: { days: ownPlan.days, since: ownPlan.since } }), devices: devices.map(({ id, platform, createdAt }) => ({ id, platform, createdAt })),
});
