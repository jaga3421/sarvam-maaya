import { isResting } from './calls';
import type { Ctx } from './ctx';
import { callStyle } from './call-style';
import { dayName, shortAnswer } from './demo';
import { DomainError } from './errors';
import { EXERCISES } from './library/exercises';
import { FAULTS } from './library/faults';
import { LANGUAGE_NAMES, spokenName } from './library/names';
import { seenIn, sessionOf } from './mistakes';
import { mistakeTopic, notTheirChoice } from './progress';
import { endedForPain, leftOutForPain, stoppedEarly, withoutLeftOut } from './rest';
import { capitalise } from './text';
import { localDate, sayNow, sayPastDay, sayWhen } from './time';
import type { ReadyTips } from './tips';
import type { Call, LanguageChoice, LogEntry, Mistake, PlannedMove, UserDoc, Workout, WorkoutLog } from './types';

type SharedFact = 'user_name' | 'local_now' | 'language_style' | 'form_point' | 'form_cue' | 'form_trend' | 'meal_tip';
type FirstCallFact = SharedFact | 'last_status' | 'last_summary' | 'today_plan' | 'today_start' | 'stretch_tip';
type SecondCallFact = SharedFact | 'workout_status' | 'workout_summary' | 'next_plan' | 'next_start' | 'recovery_tip'
  | 'call_style' | 'day_name' | 'short_answer';
export type FirstCallFacts = Record<FirstCallFact, string>;
export type SecondCallFacts = Record<SecondCallFact, string>;

/** Said when the numbers did not get through, so that nobody believes that they are saved. */
export const LOG_IT = 'I did not get your sets, so please log them in the app.';

const NONE = 'none';
/** For a workout that pain ended. The coach hears no reason, and nothing to praise. */
export const STOPPED = 'stopped early';
/** After the sets of a workout that was finished without the move that hurt. The coach hears nothing else about it. */
export const LEFT_OUT = 'They finished. They left out a move, and that was the right thing to do.';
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
  const isHurt = call.kind === 'post_workout' && (endedForPain(doc, workout) || workout.reason === 'pain');
  const shared: Record<SharedFact, string> = {
    user_name: profile.displayName,
    local_now: sayNow(ctx.now, tz),
    language_style: languageStyle(profile.language),
    ...(isHurt || leftOutForPain(doc, workout) ? NO_FORM : formFacts(doc, workout)),
    meal_tip: tips && !isHurt ? [tips.eats, ...tips.food].join(' ') : NONE,
  };
  if (call.kind === 'post_workout') {
    const next = nextAfter(doc, ctx, workout);
    const style = callStyle(doc, workout, ctx.now, call);
    return tidy<SecondCallFact>({
      ...shared,
      // Closed by a report before it began: nobody stopped early or missed it, so the coach says nothing about it.
      workout_status: isHurt ? (stoppedEarly(doc, workout) ? STOPPED : NONE) : workout.state === 'done' || workout.state === 'skipped' ? workout.state : 'not_logged',
      workout_summary: workout.log && !isHurt ? sayDone(doc, workout) : '',
      next_plan: next ? capitalise(sayPlan(next.items)) : '',
      next_start: next ? sayWhen(next.startAt, ctx.now, tz) : NONE,
      recovery_tip: isHurt ? NONE : tips?.stretches.join(' ') ?? NONE,
      call_style: style,
      day_name: dayName(doc, workout)?.toLowerCase() ?? '',
      short_answer: style === 'normal' ? '' : `${style === 'save' ? `${LOG_IT} ` : ''}${shortAnswer(doc, next, ctx)}`,
    });
  }
  const last = lastBefore(doc, workout);
  const isStopped = last !== undefined && stoppedEarly(doc, last);
  const isLeftOut = last !== undefined && leftOutForPain(doc, last);
  // First, so that it is never cut off.
  const rest = isResting(doc, ctx.now) ? `They are resting until ${sayWhen(doc.restUntil!, ctx.now, tz)}. No workout before that. ` : '';
  const ready = isLeftOut ? ` ${LEFT_OUT}` : last && !isStopped && readyLine ? ` Say: ${readyLine}` : '';
  return tidy<FirstCallFact>({
    ...shared,
    last_status: !last ? NONE : isStopped ? STOPPED : last.state,
    last_summary: rest + (isStopped ? `${sayPastDay(last.date, today)}: they stopped early, and that was the right thing to do`
      : last ? `${sayLast(withoutLeftOut(doc, last), today, MAX_LENGTH - rest.length - (ready ? ready.length + 1 : 0))}${ready && `.${ready}`}` : rest ? '' : NONE),
    today_plan: capitalise(sayPlan(workout.items)),
    today_start: sayWhen(workout.startAt, ctx.now, tz),
    stretch_tip: tips?.stretches.join(' ') ?? NONE,
  });
}

/** The next workout that is still to come. */
export const nextAfter = (doc: UserDoc, ctx: Pick<Ctx, 'now'>, workout: Workout): Workout | undefined => doc.workouts
  .filter((item) => item.id !== workout.id && isActive(item) && item.startAt > ctx.now)
  .sort((a, b) => a.startAt.localeCompare(b.startAt))[0];

/** The workout before this one that was done, that pain ended after it had begun, or that the person chose to skip. */
export function lastBefore(doc: UserDoc, workout: Workout): Workout | undefined {
  return doc.workouts
    .filter((item) => item.startAt < workout.startAt && item.id !== workout.id
      && (item.state === 'done' || (item.state === 'skipped' && !notTheirChoice(item)) || stoppedEarly(doc, item)))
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

/** How the coach speaks this language. */
export function languageStyle({ code, mix }: LanguageChoice): string {
  const words = 'mixed with common English words such as workout, set, time and push-up.';
  if (code === 'en') return 'Simple Indian English.';
  if (!mix) return `Everyday spoken ${LANGUAGE_NAMES[code]}. Keep exercise names in English.`;
  if (code === 'ta') return `Tanglish: everyday spoken Tamil ${words} Never formal or literary Tamil.`;
  if (code === 'hi') return `Hinglish: everyday spoken Hindi ${words}`;
  return `Everyday spoken ${LANGUAGE_NAMES[code]} mixed with common English words such as workout, set and time.`;
}

/** The one form point a call about this workout brings up. None before it, and none when its sets were only told. */
export function raisedMistake(doc: UserDoc, workout: Workout): Mistake | undefined {
  const exerciseIds = [...workout.items, ...(workout.log?.entries ?? [])].map((item) => item.exerciseId);
  return seenIn(doc, workout.id, exerciseIds);
}

const NO_FORM = { form_point: NONE, form_cue: NONE, form_trend: NONE };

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

function sayDone(doc: UserDoc, workout: Workout): string {
  if (!leftOutForPain(doc, workout)) return capitalise(sayLog(workout));
  return `${capitalise(sayLog(withoutLeftOut(doc, workout), MAX_LENGTH - LEFT_OUT.length - 2))}. ${LEFT_OUT}`;
}

/** Empty when there is nothing to say. Joins whole moves only, so a long workout is never cut in the middle of a number. */
function joinMoves(moves: string[], limit: number): string {
  let text = '';
  for (const move of moves) {
    const longer = text ? `${text}, ${move}` : move;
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

/** What was logged for each move: its spoken name, "3 sets: 10, 8 and 6 reps", and the weight, "8 kg", when there was one. */
export function saidMoves({ log }: { log?: Pick<WorkoutLog, 'entries'> }): { exerciseId: string; name: string; amounts: string; kg?: string }[] {
  return (log?.entries ?? []).flatMap((entry: LogEntry) => {
    const isHold = entry.sets.some((set) => set.holdSeconds !== undefined);
    const sets = entry.sets.filter((set) => (isHold ? set.holdSeconds : set.reps) !== undefined);
    const amounts = sets.map((set) => (isHold ? set.holdSeconds : set.reps)!);
    if (amounts.length === 0) return [];
    const weights = sets.map(({ weightKg }) => weightKg ?? 0);
    const kg = weights.every((weight) => weight === weights[0]) ? `${weights[0]}` : `${weights.slice(0, -1).join(', ')} and ${weights.at(-1)}`;
    const eachSide = EXERCISES.some((move) => move.id === entry.exerciseId && move.eachSide);
    return [{ exerciseId: entry.exerciseId, name: spokenName(entry.exerciseId, entry.variant), amounts: sayAmounts(amounts, isHold, eachSide), ...(weights.some((weight) => weight > 0) && { kg: `${kg} kg` }) }];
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
