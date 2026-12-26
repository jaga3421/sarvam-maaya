import type { Ctx } from './ctx';
import { dayName, isShortCall, shortAnswer } from './demo';
import { DomainError } from './errors';
import { EXERCISES } from './library/exercises';
import { FAULTS } from './library/faults';
import { howTo } from './library/how-to';
import { LANGUAGE_NAMES, spokenName } from './library/names';
import { currentMistake, justFixed, sessionOf } from './mistakes';
import { mistakeTopic, notTheirChoice } from './progress';
import { endedForPain } from './rest';
import { capitalise } from './text';
import { epochDay, localDate, sayNow, sayPastDay, sayWhen } from './time';
import type { ReadyTips } from './tips';
import type { Call, Equipment, Felt, LanguageChoice, LogEntry, Mistake, PlannedMove, UserDoc, Workout } from './types';

type SharedFact = 'user_name' | 'local_now' | 'language_style' | 'form_point' | 'form_cue' | 'form_trend' | 'meal_tip'
  | 'how_1' | 'how_2' | 'how_3' | 'how_4' | 'how_5' | 'recent_workouts';
type FirstCallFact = SharedFact | 'last_status' | 'last_summary' | 'today_plan' | 'today_start' | 'stretch_tip';
type SecondCallFact = SharedFact | 'workout_status' | 'workout_summary' | 'next_plan' | 'next_start' | 'recovery_tip'
  | 'last_same' | 'call_style' | 'day_name' | 'short_answer';
export type FirstCallFacts = Record<FirstCallFact, string>;
export type SecondCallFacts = Record<SecondCallFact, string>;

const NONE = 'none';
/** For a workout that pain ended. The coach hears no reason, and nothing to praise. */
export const STOPPED = 'stopped early';
const MAX_LENGTH = 240;
/** Three ideas, and how the person eats. */
const LONGER: Record<string, number> = { meal_tip: 400, stretch_tip: 400, recovery_tip: 400 };

/**
 * Everything the coach may know in one call. Never add weight, height, waist, injuries, notes or the user's ID.
 * `call_token` is not here: only its hash is stored, so the service adds it. `readyLine` is a checked sentence about the
 * last workout for the coach to say, and `tips` are checked ideas.
 */
export function buildFacts(doc: UserDoc, ctx: Ctx, call: Call, readyLine = '', tips?: ReadyTips): FirstCallFacts | SecondCallFacts {
  const { profile } = doc;
  if (!profile) throw new DomainError('PROFILE_NEEDED');
  const workout = doc.workouts.find((item) => item.id === call.workoutId);
  if (!workout) throw new DomainError('NOT_FOUND');
  const tz = profile.timeZone;
  const today = localDate(ctx.now, tz);

  // After pain, nothing about the moves, so that the coach cannot bring it up.
  const isHurt = call.kind === 'post_workout' && endedForPain(doc, workout);
  const shared: Record<SharedFact, string> = {
    user_name: profile.displayName,
    local_now: sayNow(ctx.now, tz),
    language_style: languageStyle(profile.language),
    ...(isHurt ? NO_FORM : formFacts(doc, workout)),
    ...howFacts(isHurt ? [] : call.kind === 'post_workout' && workout.log ? workout.log.entries : workout.items, profile.equipment),
    recent_workouts: isHurt ? NONE : recentWorkouts(doc, workout, today),
    meal_tip: tips && !isHurt ? [tips.eats, ...tips.food].join(' ') : NONE,
  };
  if (call.kind === 'post_workout') {
    const next = nextAfter(doc, ctx, workout);
    const isShort = isShortCall(doc, workout);
    return tidy<SecondCallFact>({
      ...shared,
      workout_status: isHurt ? STOPPED : workout.state === 'done' || workout.state === 'skipped' ? workout.state : 'not_logged',
      workout_summary: workout.log && !isHurt ? capitalise(sayLog(workout)) : '',
      next_plan: next ? capitalise(sayPlan(next.items)) : '',
      next_start: next ? sayWhen(next.startAt, ctx.now, tz) : NONE,
      recovery_tip: isHurt ? NONE : tips?.stretches.join(' ') ?? NONE,
      last_same: isHurt ? NONE : lastSame(doc, workout, today),
      call_style: isShort ? 'short' : 'normal',
      day_name: dayName(doc, workout)?.toLowerCase() ?? '',
      short_answer: isShort ? shortAnswer(doc, next, ctx) : '',
    });
  }
  const last = lastBefore(doc, workout);
  const isStopped = last !== undefined && endedForPain(doc, last);
  const ready = last && !isStopped && readyLine ? ` Say: ${readyLine}` : '';
  return tidy<FirstCallFact>({
    ...shared,
    last_status: !last ? NONE : isStopped ? STOPPED : last.state,
    last_summary: isStopped ? `${sayPastDay(last.date, today)}: they stopped early, and that was the right thing to do`
      : last ? `${sayLast(last, today, MAX_LENGTH - (ready ? ready.length + 1 : 0))}${ready && `.${ready}`}` : NONE,
    today_plan: capitalise(sayPlan(workout.items)),
    today_start: sayWhen(workout.startAt, ctx.now, tz),
    stretch_tip: tips?.stretches.join(' ') ?? NONE,
  });
}

/** The next workout that is still to come. */
export const nextAfter = (doc: UserDoc, ctx: Pick<Ctx, 'now'>, workout: Workout): Workout | undefined => doc.workouts
  .filter((item) => item.id !== workout.id && isActive(item) && item.startAt > ctx.now)
  .sort((a, b) => a.startAt.localeCompare(b.startAt))[0];

/** The workout before this one that was done, that pain ended, or that the person chose to skip. */
export function lastBefore(doc: UserDoc, workout: Workout): Workout | undefined {
  return doc.workouts
    .filter((item) => item.startAt < workout.startAt && item.id !== workout.id
      && (item.state === 'done' || (item.state === 'skipped' && !notTheirChoice(item)) || endedForPain(doc, item)))
    .sort((a, b) => b.startAt.localeCompare(a.startAt))[0];
}

const isActive = (workout: Workout): boolean =>
  workout.state === 'planned' || workout.state === 'confirmed' || workout.state === 'in_progress';

/** One line of plain text each, never too long. Nothing to say becomes "none". */
function tidy<Name extends string>(facts: Record<Name, string>): Record<Name, string> {
  const entries = Object.entries<string>(facts).map(([name, value]) =>
    [name, value.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').trim().slice(0, LONGER[name] ?? MAX_LENGTH).trim() || NONE]);
  return Object.fromEntries(entries) as Record<Name, string>;
}

function languageStyle({ code, mix }: LanguageChoice): string {
  const words = 'mixed with common English words such as workout, set, time and push-up.';
  if (code === 'en') return 'Simple Indian English.';
  if (!mix) return `Everyday spoken ${LANGUAGE_NAMES[code]}. Keep exercise names in English.`;
  if (code === 'ta') return `Tanglish: everyday spoken Tamil ${words} Never formal or literary Tamil.`;
  if (code === 'hi') return `Hinglish: everyday spoken Hindi ${words}`;
  return `Everyday spoken ${LANGUAGE_NAMES[code]} mixed with common English words such as workout, set and time.`;
}

/** The one form point a call about this workout brings up, if there is one. */
export function raisedMistake(doc: UserDoc, workout: Workout): Mistake | undefined {
  const exerciseIds = [...workout.items, ...(workout.log?.entries ?? [])].map((item) => item.exerciseId);
  return currentMistake(doc, exerciseIds) ?? justFixed(doc, exerciseIds);
}

const NO_FORM = { form_point: NONE, form_cue: NONE, form_trend: NONE };

/** How to do each move, once each, in our own checked steps. More than five are left out. */
function howFacts(moves: readonly Pick<PlannedMove, 'exerciseId' | 'variant'>[], owned: readonly Equipment[]): Record<`how_${1 | 2 | 3 | 4 | 5}`, string> {
  const texts = new Set(moves.flatMap((move) => {
    const steps = howTo(move, owned)?.steps;
    return steps ? [`${capitalise(spokenName(move.exerciseId, move.variant))}: ${steps.join(' ')}`] : [];
  }));
  const [how_1 = NONE, how_2 = NONE, how_3 = NONE, how_4 = NONE, how_5 = NONE] = texts;
  return { how_1, how_2, how_3, how_4, how_5 };
}

const DAYS_BACK = 7;
const FELT: Record<Felt, string> = { easy: 'easy', right: 'about right', hard: 'hard' };
/** The workouts done before this one, the newest first. Never one that pain ended. */
const doneBefore = (doc: UserDoc, workout: Workout): Workout[] => doc.workouts
  .filter((item) => item.id !== workout.id && item.state === 'done' && item.startAt < workout.startAt && !endedForPain(doc, item))
  .toSorted((a, b) => b.startAt.localeCompare(a.startAt));

/** "Thursday: calisthenics, felt hard; Tuesday: resistance". */
const recentWorkouts = (doc: UserDoc, workout: Workout, today: string): string => joinMoves(doneBefore(doc, workout)
  .filter(({ date }) => epochDay(today) - epochDay(date) <= DAYS_BACK)
  .map(({ date, type, log }) => `${sayPastDay(date, today)}: ${type}${log?.felt ? `, felt ${FELT[log.felt]}` : ''}`), MAX_LENGTH, '; ');

/** What was done the last time for each of today's moves: "Tuesday: knee push-ups 2 sets of 8; Monday: squats 2 sets of 8". */
function lastSame(doc: UserDoc, workout: Workout, today: string): string {
  const before = doneBefore(doc, workout).map((item) => ({ day: sayPastDay(item.date, today), moves: saidMoves(item) }));
  const names = new Set((workout.log ? saidMoves(workout) : plannedMoves(workout.items)).map(({ name }) => name));
  return joinMoves([...names].flatMap((name) => {
    for (const { day, moves } of before) {
      const same = moves.find((move) => move.name === name);
      if (same) return [`${day}: ${name} ${same.amounts}`];
    }
    return [];
  }), MAX_LENGTH, '; ');
}

function formFacts(doc: UserDoc, workout: Workout): Record<'form_point' | 'form_cue' | 'form_trend', string> {
  const mistake = raisedMistake(doc, workout);
  if (!mistake) return NO_FORM;
  if (mistake.state === 'fixed') {
    return { form_point: `${capitalise(mistakeTopic(mistake))} looks good now`, form_cue: NONE, form_trend: 'fixed' };
  }
  const { reps, faulty } = sessionOf(doc.sets, mistake.latestWorkoutId, mistake.exerciseId);
  const isNew = mistake.openedInWorkoutId === mistake.latestWorkoutId;
  return {
    form_point: FAULTS[mistake.fault].point(faulty(mistake.fault), reps),
    form_cue: FAULTS[mistake.fault].cue,
    form_trend: mistake.state === 'improving' ? 'improving' : isNew ? 'new' : 'same',
  };
}

function sayLast(workout: Workout, today: string, limit: number): string {
  const day = sayPastDay(workout.date, today);
  const logged = sayLog(workout, limit - day.length - 2);
  return workout.state === 'done' && logged
    ? `${day}: ${logged}`
    : `${day}: the ${workout.type} workout ${workout.state === 'done' ? 'was done' : 'did not happen'}`;
}

/** Empty when there is nothing to say. Joins whole moves only, so a long workout is never cut in the middle of a number. */
function joinMoves(moves: string[], limit: number, between = ', '): string {
  let text = '';
  for (const move of moves) {
    const longer = text ? `${text}${between}${move}` : move;
    if (longer.length > limit) break;
    text = longer;
  }
  return text;
}

const sayPlan = (items: readonly PlannedMove[]): string => joinMoves(plannedMoves(items).map(({ name, amounts }) => `${name} ${amounts}`), MAX_LENGTH);

/** What is planned for each move: its spoken name, and "2 sets of 10". */
export const plannedMoves = (items: readonly PlannedMove[]): { exerciseId: string; name: string; amounts: string }[] => items.map((item) => ({
  exerciseId: item.exerciseId,
  name: spokenName(item.exerciseId, item.variant),
  amounts: sayAmounts(Array.from({ length: item.sets }, () => item.reps ?? item.holdSeconds ?? 0), item.holdSeconds !== undefined, item.eachSide),
}));

/** What was logged for each move: its spoken name, and "3 sets: 10, 8 and 6 reps". */
export function saidMoves(workout: Workout): { exerciseId: string; name: string; amounts: string }[] {
  return (workout.log?.entries ?? []).flatMap((entry: LogEntry) => {
    const isHold = entry.sets.some((set) => set.holdSeconds !== undefined);
    const amounts = entry.sets.flatMap((set) => (isHold ? set.holdSeconds : set.reps) ?? []);
    if (amounts.length === 0) return [];
    const eachSide = EXERCISES.some((move) => move.id === entry.exerciseId && move.eachSide);
    return [{ exerciseId: entry.exerciseId, name: spokenName(entry.exerciseId, entry.variant), amounts: sayAmounts(amounts, isHold, eachSide) }];
  });
}

const sayLog = (workout: Workout, limit = MAX_LENGTH): string =>
  joinMoves(saidMoves(workout).map(({ name, amounts }) => `${name} ${amounts}`), limit);

/** "2 sets of 10", "3 sets: 10, 8 and 6 reps", "2 holds of 15 seconds each side". The count is always there: without it, "6 and 4" was told as 4 sets. */
function sayAmounts(amounts: number[], isHold: boolean, eachSide: boolean): string {
  const one = isHold ? 'hold' : 'set';
  const same = amounts.every((amount) => amount === amounts[0]);
  const text = same
    ? `${amounts.length} ${one}${amounts.length === 1 ? '' : 's'} of ${amounts[0]}`
    : `${amounts.length} ${one}s: ${amounts.slice(0, -1).join(', ')} and ${amounts.at(-1)}${isHold ? '' : ' reps'}`;
  return `${text}${isHold ? ' seconds' : ''}${eachSide ? ' each side' : ''}`;
}
