import { DomainError } from './errors';
import { notTheirChoice } from './progress';
import { stoppedEarly } from './rest';
import { ofOwnPlan } from './targets';
import { addDays, addMinutes, localDate } from './time';
import type { Call, Instant, SetResult, UserDoc, Workout } from './types';

// Keeps a document small, section 6. Whatever a rule or a page still reads stays, so nobody can see the difference.

interface Age { /** Older than this, sets and calls go. */ days: number; /** Older than this, only the sums of a workout stay. The month on the home page still opens a day before that. */ logDays: number; /** Older than this, reps and call replies go. */ detailDays: number;
  /** Whether old streaks go too, except the best and the latest two. */ dropsStreaks: boolean }

/** [TUNE] */
const USUAL: Age = { days: 14, logDays: 62, detailDays: 2, dropsStreaks: false };
/** For a document that is too big all the same, such as after a day with very many sets. */
const TIGHT: Age = { days: 7, logDays: 7, detailDays: 0, dropsStreaks: true };
/** Below the 400 KB of the store, so that a pain report always finds room. [TUNE] */
const FULL_BYTES = 350_000;

const DAY_MINUTES = 24 * 60;
const isOpen = ({ state }: Workout | Call): boolean =>
  ['planned', 'confirmed', 'in_progress', 'scheduled', 'ringing', 'in_call'].includes(state);
const isCounted = (workout: Workout): boolean => workout.state === 'done' || (workout.state === 'skipped' && !notTheirChoice(workout));
const keyOf = ({ exerciseId, variant }: { exerciseId: string; variant?: string }): string => `${exerciseId} ${variant ?? ''}`;

/** Returns the same document when there is nothing to shorten. */
export function shorten(doc: UserDoc, now: Instant, { days, logDays, detailDays, dropsStreaks }: Age = USUAL): UserDoc {
  if (!doc.profile) return doc;
  const today = localDate(now, doc.profile.timeZone);
  const oldest = addDays(today, -days);
  const oldestLog = addDays(today, -logDays);
  const isOld = (workout: Workout) => workout.date < oldestLog && !isOpen(workout);
  // Among the old ones only: a pain report can still take back a recent log, and then an older one counts again.
  // The own plan has its own ones, because it does not look at other logs.
  const targets = targetSources(doc.workouts.filter(isOld), ofOwnPlan(doc).filter(isOld));
  // The first call tells what happened last, however long ago that was.
  const last = doc.workouts.filter((workout) => isCounted(workout) || stoppedEarly(doc, workout)).reduce<Workout | null>((a, b) => (a && a.startAt >= b.startAt ? a : b), null);
  const named = new Set(doc.mistakes.flatMap((mistake) => [mistake.openedInWorkoutId, mistake.latestWorkoutId]));

  const isPassed = dropsStreaks ? passedStreaks(doc.workouts) : () => false;

  const workouts = doc.workouts.flatMap((workout) => {
    if (!isOld(workout) || workout === last) return [workout];
    if (isPassed(workout) && !targets.has(workout) && !named.has(workout.id)) return [];
    // A streak does not count these, and nothing else looks back at them.
    if (!isCounted(workout) && !named.has(workout.id)) return [];
    return [shortWorkout(workout, targets.get(workout) ?? new Set())];
  });

  const dates = new Map(workouts.map((workout) => [workout.id, workout.date]));
  const detailsFrom = addDays(today, -detailDays);
  const sets = doc.sets.flatMap((set): SetResult[] => {
    const date = dates.get(set.workoutId);
    // The latest session of a mistake is still told: "7 of 10 reps last time".
    const isTold = doc.mistakes.some(({ latestWorkoutId, exerciseId }) => latestWorkoutId === set.workoutId && exerciseId === set.exerciseId);
    if (date === undefined || (date < oldest && !isTold)) return [];
    // `faultyReps` was counted from the reps when the set was saved.
    const isDetailed = set.perRep.length > 0 && (detailDays === 0 || date < detailsFrom);
    return [isDetailed ? { ...set, perRep: [] } : set];
  });

  const callsFrom = addMinutes(now, -days * DAY_MINUTES);
  const repliesFrom = addMinutes(now, -Math.max(detailDays, 1) * DAY_MINUTES);
  const calls = doc.calls.flatMap((call) => {
    if (isOpen(call)) return [call];
    const at = call.endedAt ?? call.dueAt;
    if (at < callsFrom) return [];
    return [at < repliesFrom ? shortCall(call) : call];
  });

  const isSame = <T>(before: T[], after: T[]) => before.length === after.length && before.every((item, i) => item === after[i]);
  if (isSame(doc.workouts, workouts) && isSame(doc.sets, sets) && isSame(doc.calls, calls)) return doc;
  return { ...doc, workouts, sets, calls };
}

/**
 * Finds the workouts without which the best and the current streak stay the same. A skipped one goes only if the counted
 * one before it was skipped too, so that no two streaks become one. The latest two stay, because yesterday's skipped
 * workout can still become done and join them.
 */
function passedStreaks(workouts: readonly Workout[]): (workout: Workout) => boolean {
  const streaks: Workout[][] = [[]];
  const breaks: Workout[] = [];
  for (const workout of workouts.filter(isCounted).sort((a, b) => (a.startAt < b.startAt ? -1 : 1))) {
    if (workout.state === 'done') streaks.at(-1)!.push(workout);
    else {
      if (streaks.at(-1)!.length === 0) breaks.push(workout);
      else streaks.push([]);
    }
  }
  const best = streaks.reduce((a, b) => (b.length > a.length ? b : a));
  const latest = streaks.filter(({ length }) => length > 0).slice(-2);
  const passed = new Set([...breaks, ...streaks.filter((one) => one !== best && !latest.includes(one)).flat()]);
  return (workout) => passed.has(workout);
}

/** For each list and each move, the newest workout whose log can give its next target, as `targetFromLogs` chooses it. */
function targetSources(...lists: (readonly Workout[])[]): Map<Workout, Set<string>> {
  const sources = new Map<Workout, Set<string>>();
  for (const workouts of lists) for (const [key, workout] of newestLogs(workouts)) sources.set(workout, (sources.get(workout) ?? new Set()).add(key));
  return sources;
}

function newestLogs(workouts: readonly Workout[]): Map<string, Workout> {
  const newest = new Map<string, Workout>();
  for (const workout of workouts) {
    if (workout.state !== 'done' || workout.reason === 'pain') continue;
    const planned = new Set(workout.items.map(keyOf));
    for (const key of new Set((workout.log?.entries ?? []).map(keyOf))) {
      const before = newest.get(key);
      if (planned.has(key) && (!before || workout.startAt > before.startAt)) newest.set(key, workout);
    }
  }
  return newest;
}

/** Keeps what the streak needs, and of the plan and the log only the moves that still give a target. */
function shortWorkout(workout: Workout, moves: ReadonlySet<string>): Workout {
  const { log, items } = workout;
  const isWanted = (item: { exerciseId: string; variant?: string }) => moves.has(keyOf(item));
  const isShort = items.every(isWanted) && (moves.size > 0 ? log?.note === undefined && log?.entries.every(isWanted) : !log)
    && !workout.movedFrom && !workout.doneAt;
  if (isShort) return workout;
  const { log: _, movedFrom: __, doneAt: ___, ...rest } = workout;
  if (!log || moves.size === 0) return { ...rest, items: [] };
  const { note: ____, ...kept } = log;
  return { ...rest, items: items.filter(isWanted), log: { ...kept, entries: log.entries.filter(isWanted) } };
}

/** Without its replies and its token, which has ended. The mark of its link stays: it says that minutes were used. */
function shortCall(call: Call): Call {
  if (!call.tokenHash && !call.interactionId && call.events.every(({ action }) => action === 'link')) return call;
  const { tokenHash: _, tokenExpiresAt: __, interactionId: ___, ...rest } = call;
  return { ...rest, events: call.events.filter(({ action }) => action === 'link') };
}

const sizeOf = (doc: UserDoc): number => new TextEncoder().encode(JSON.stringify(doc)).length;

/**
 * Makes room when a document is nearly full. Throws TOO_LARGE if the change from `before` still makes it bigger than it may
 * be, unless it `mustSave`: the store has room left for that.
 */
export function makeRoom(doc: UserDoc, before: UserDoc, now: Instant, mustSave: boolean, full = FULL_BYTES): UserDoc {
  if (doc === before || sizeOf(doc) <= full) return doc;
  const small = shorten(doc, now, TIGHT);
  const size = sizeOf(small);
  if (size > full && !mustSave && size > sizeOf(before)) throw new DomainError('TOO_LARGE');
  return small;
}
