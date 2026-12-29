import type { CallCard, CallTime, DayPlan, DayTile, HomeView, LiveView, MoveView, WorkoutCard, WorkoutView } from "@/contracts/calls";
import type { ProfileView } from "@/contracts/profile";
import { callTimes, currentWorkout, isResting, toTell } from "@/domain/calls";
import { dayName, isShortCall } from "@/domain/demo";
import { DomainError } from "@/domain/errors";
import { saidMoves } from "@/domain/facts";
import { EXERCISES } from "@/domain/library/exercises";
import { FAULTS } from "@/domain/library/faults";
import { howTo } from "@/domain/library/how-to";
import { LANGUAGE_NAMES } from "@/domain/library/names";
import { moveName } from "@/domain/library/names";
import { hasOwn, isLive, OWN, ownFault, ownMove, type OwnTexts } from "@/domain/library/own-language";
import { LIMITS } from "@/domain/limits";
import { waitsForConfirm } from "@/domain/log";
import { seenLastTime, sessionOf } from "@/domain/mistakes";
import { leftOut, leftOutOfOwn } from "@/domain/plan";
import { insight, lastDays, markOn, pastDays, streak, weekOf } from "@/domain/progress";
import { leftOutForPain, stoppedEarly } from "@/domain/rest";
import { capitalise } from "@/domain/text";
import { addDays, addSeconds, localDate, sayClock, sayWhen } from "@/domain/time";
import type { Call, Id, Instant, LocalDate, Mistake, PlannedMove, Profile, UserDoc, Workout } from "@/domain/types";

const UPCOMING = 6;

export function needProfile(doc: UserDoc): Profile {
  if (!doc.profile) throw new DomainError("PROFILE_NEEDED");
  return doc.profile;
}

const moveOf = (id: string) => EXERCISES.find((move) => move.id === id);

const nameOf = ({ exerciseId, variant }: PlannedMove): string => moveName(exerciseId, variant);

const targetOf = ({ sets, reps, holdSeconds, eachSide }: PlannedMove): string =>
  `${sets} × ${reps ?? `${holdSeconds} s`}${eachSide ? " each side" : ""}`;

function workoutCard(doc: UserDoc, workout: Workout, profile: Profile, now: Instant): WorkoutCard {
  const { id, date, startAt, state, type, items, ownDay } = workout;
  const name = dayName(doc, workout);
  return {
    id, date, startAt, when: sayWhen(startAt, now, profile.timeZone), state, type,
    ...(name && { name }), ...(ownDay !== undefined && { isOwn: true }),
    ...(type === "yoga" && ownDay === undefined && profile.goals[0] !== "mobility" && { isEasy: true }),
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
    ...item, name: nameOf(item), ...(moveOf(item.exerciseId)?.type === "resistance" && { hasWeight: true as const }), steps: words?.steps ?? [], cue: words?.cue ?? "", ...(own && { own }),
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
  const mistake = seenLastTime(doc, workout);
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

const didOf = (workout: Pick<Workout, "log">) => saidMoves(workout).map(({ name, amounts, kg }) => ({ name: capitalise(name), amounts: kg ? `${amounts} with ${kg}` : amounts }));

/** What was done in a workout that is over, and the note. Without a log, from the sets that had arrived. */
function whatWasDone(doc: UserDoc, workout: Workout): Pick<DayTile, "did" | "note" | "partly"> {
  const { id, state, log } = workout;
  if (state !== "done" && state !== "skipped") return {};
  const sets = log ? [] : doc.sets.filter((set) => set.workoutId === id);
  const entries = log?.entries ?? [...new Set(sets.map(({ exerciseId }) => exerciseId))].map((exerciseId) => {
    const own = sets.filter((set) => set.exerciseId === exerciseId);
    return { exerciseId, variant: own[0]!.variant, sets: own };
  });
  const did = didOf({ log: { entries, source: "sets", confirmedAt: "" } });
  const done = workout.items.filter((item) => log?.entries.some((entry) => entry.exerciseId === item.exerciseId && entry.sets.length > 0)).length;
  // A workout that pain ended or changed has words of its own.
  const isPart = state === "done" && done > 0 && done < workout.items.length && !stoppedEarly(doc, workout) && !leftOutForPain(doc, workout);
  return { ...(did.length > 0 && { did }), ...(isPart && { partly: { done, of: workout.items.length } }), ...(log?.note && { note: log.note }) };
}

/** The one workout that stands for a day: the done one, else the open one, else the last that did not move away. */
function workoutOn({ workouts }: UserDoc, date: LocalDate): Workout | undefined {
  const onDay = workouts.filter((workout) => workout.date === date && workout.state !== "moved");
  return onDay.findLast(({ state }) => state === "done") ?? onDay.findLast(({ state }) => state !== "skipped") ?? onDay.at(-1);
}

/** Where the person moved the workout of this day, such as "tomorrow", while it is still to come there. */
function movedFrom(doc: UserDoc, date: LocalDate, { timeZone }: Profile, now: Instant): string | null {
  const moved = doc.workouts.findLast((workout) => workout.date === date && workout.state === "moved" && workout.reason === "user_moved");
  const copy = moved && currentWorkout(doc, moved.id);
  return copy && activeWorkouts(doc).includes(copy) ? sayWhen(copy.startAt, now, timeZone).split(" at ")[0]! : null;
}

const isHurt = (doc: UserDoc, workout: Workout | undefined): boolean =>
  workout?.state === "skipped" && workout.reason === "pain" && !stoppedEarly(doc, workout);

function dayTile(doc: UserDoc, { date, mark }: Pick<DayTile, "date" | "mark">): DayTile {
  const workout = workoutOn(doc, date);
  if (!workout) return { date, mark };
  const name = dayName(doc, workout);
  const felt = workout.log?.felt;
  return {
    date, mark, type: workout.type, ...(name && { name }), ...whatWasDone(doc, workout), ...(felt && { felt }), ...(isHurt(doc, workout) && { isHurt: true as const }),
    ...(leftOutForPain(doc, workout) && { leftOut: true as const }),
  };
}

const LIVE: Call["state"][] = ["in_call", "ringing", "scheduled"];

/** When the coach rings about today's workout, or rang. With the consent, no call is promised that nobody has planned. */
function callTimesOf(doc: UserDoc, workout: Workout | undefined, profile: Profile, now: Instant): HomeView["callTimes"] {
  if (!workout || workout.state === "skipped") return { before: null, after: null };
  const planned = callTimes(workout, profile);
  const mayCall = doc.consents.calls?.granted ?? false;
  const timeOf = (kind: "pre_workout" | "post_workout"): CallTime => {
    const calls = doc.calls.filter((call) => call.kind === kind && currentWorkout(doc, call.workoutId)?.id === workout.id);
    const say = (at: Instant, state: CallTime["state"]) => ({ at, clock: sayClock(at, profile.timeZone), state });
    // One that is due, rings or runs is still planned until it ends.
    const live = LIVE.map((state) => calls.findLast((call) => call.state === state)).find((call) => call !== undefined);
    if (live) return say(live.dueAt, "planned");
    // A call of yesterday can have moved its workout to today.
    const ofToday = calls.filter(({ answeredAt, dueAt }) => localDate(answeredAt ?? dueAt, profile.timeZone) === workout.date);
    const done = ofToday.findLast(({ state }) => state === "completed");
    if (done) return say(done.dueAt, "done");
    if (mayCall) return say(ofToday.findLast(({ state }) => state === "missed")?.dueAt ?? planned[kind], "over");
    return say(planned[kind], planned[kind] < now || workout.state === "done" ? "over" : "planned");
  };
  return { before: timeOf("pre_workout"), after: timeOf("post_workout") };
}

/** How to do the moves of these workouts. */
function howToOf(doc: UserDoc, ids: (Id | undefined)[], profile: Profile): HomeView["howTo"] {
  const texts = ownOf(profile);
  const { code } = profile.language;
  const items = doc.workouts.filter(({ id }) => ids.includes(id)).flatMap((workout) => workout.items);
  return {
    moves: Object.fromEntries(items.map((item) => moveView(item, profile)).filter(({ steps }) => steps.length > 0)
      .map(({ name, steps, cue, own }) => [name, { steps, cue, ...(own && { own }) }])),
    ...(texts && { ownLanguage: { code, name: LANGUAGE_NAMES[code], isChecked: texts.isChecked } }),
  };
}

export function homeView(doc: UserDoc, now: Instant): HomeView {
  const profile = needProfile(doc);
  const [next, ...later] = activeWorkouts(doc).map((workout) => workoutCard(doc, workout, profile, now));
  const call = activeCall(doc);
  const today = localDate(now, profile.timeZone);
  const short = doc.workouts.findLast((workout) => workout.date === today && isShortCall(doc, workout));
  const past = unconfirmed(doc, now);
  const isStopped = (workout: Workout) => stoppedEarly(doc, workout);
  const dayPlan = (date: LocalDate): DayPlan => {
    const workout = workoutOn(doc, date);
    const movedTo = workout ? null : movedFrom(doc, date, profile, now);
    return {
      date, mark: markOn(doc.workouts, profile, date, isStopped), workout: workout ? workoutCard(doc, workout, profile, now) : null,
      ...(movedTo && { movedTo }), ...(isHurt(doc, workout) && { isHurt: true as const }),
      ...(workout && leftOutForPain(doc, workout) && { leftOut: true as const }), ...(workout && whatWasDone(doc, workout)),
    };
  };
  const upcoming = later.slice(0, UPCOMING);
  const plan = { today: dayPlan(today), tomorrow: dayPlan(addDays(today, 1)) };
  return {
    serverNow: now, timeZone: profile.timeZone, displayName: profile.displayName, demo: doc.kind === "sample",
    next: next ?? null, upcoming, howTo: howToOf(doc, [next, ...upcoming, plan.today.workout, plan.tomorrow.workout].map((card) => card?.id), profile),
    ...(short && { shortCall: { name: dayName(doc, short) ?? "Your workout", logged: didOf(short) } }),
    ...(toTell(doc, now) && !isResting(doc, now) && { canTell: true as const }),
    streak: streak(doc.workouts), week: weekOf(doc.workouts, profile, now, isStopped), insight: insight(doc),
    days: lastDays(doc.workouts, profile, now, isStopped).map((day) => dayTile(doc, day)),
    past: pastDays(doc.workouts, profile, now, isStopped).map((day) => dayTile(doc, day)),
    plan,
    callTimes: callTimesOf(doc, workoutOn(doc, today), profile, now),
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
