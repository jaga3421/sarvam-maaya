import { callsFor, cancelCalls, retimeCalls } from './calls';
import type { Ctx } from './ctx';
import { DomainError } from './errors';
import { EXERCISES } from './library/exercises';
import type { Exercise } from './library/types';
import { LIMITS } from './limits';
import { assertRested } from './rest';
import { targetFromLogs } from './targets';
import { addDays, localDate, toInstant, weekday } from './time';
import { assertDayHasCome, assertWorkoutTransition } from './transitions';
import type {
  Call, Equipment, Goal, Id, LocalDate, PlannedMove, Profile, PushUpVariant, UserDoc, Workout, WorkoutType,
} from './types';

export const SLOTS: Record<WorkoutType, string[][]> = {
  calisthenics: [
    ['push_up', 'plank'], ['squat', 'glute_bridge'], ['glute_bridge', 'cat_cow'],
    ['plank', 'downward_dog', 'cat_cow'], ['reverse_lunge', 'tree_pose'],
  ],
  yoga: [
    ['cat_cow', 'childs_pose'], ['downward_dog', 'childs_pose'], ['warrior_2', 'glute_bridge'],
    ['tree_pose', 'childs_pose', 'plank'], ['childs_pose', 'glute_bridge'],
  ],
  resistance: [
    ['goblet_squat', 'squat'], ['bent_over_row', 'curl'], ['floor_press', 'push_up'],
    ['curl', 'glute_bridge'], ['shoulder_press', 'plank'],
  ],
};
export const FILL = ['glute_bridge', 'cat_cow', 'squat', 'tree_pose', 'childs_pose', 'plank', 'downward_dog'];

const SEQUENCES: Record<Goal, WorkoutType[]> = {
  strength: ['calisthenics', 'resistance'],
  stamina: ['calisthenics', 'yoga', 'calisthenics', 'resistance'],
  mobility: ['yoga', 'calisthenics', 'yoga', 'resistance'],
  habit: ['calisthenics', 'yoga', 'resistance'],
};
const RESISTANCE_EQUIPMENT: Equipment[] = ['dumbbells', 'band', 'bottles_backpack'];
const EQUIPMENT_NAMES: Record<Equipment, string> = {
  mat: 'a mat', chair: 'a chair', dumbbells: 'dumbbells', band: 'a band', bottles_backpack: 'bottles and a backpack',
};

const isHeavy = (profile: Profile): boolean =>
  (profile.measurements.at(-1)?.weightKg ?? 0) >= LIMITS.joinedMoveWeightKg;

/** Why this person does not get this move, in words for them, or undefined if they may have it. */
function blockedBy(move: Exercise, profile: Profile): string | undefined {
  const open = profile.injuries.filter((item) => !item.cleared);
  if (open.some((item) => item.exerciseId === move.id)) return 'You told us this one hurts';
  const injury = open.find((item) => move.loads.includes(item.area));
  if (injury) return `You told us your ${injury.area} hurts`;
  if (move.level > (profile.experience === 'new' ? 1 : 2)) return 'For later: a harder move';
  if (move.id === 'reverse_lunge' && isHeavy(profile)) return 'For later: a harder move';
  if (move.equipment.length > 0 && !move.equipment.some((item) => profile.equipment.includes(item))) {
    return `Needs ${EQUIPMENT_NAMES[move.equipment[0]]}`;
  }
  return undefined;
}

/** Moves this person does not get, with the reason. With a type, only the moves that type would use. */
export function leftOut(profile: Profile, type?: WorkoutType): { name: string; why: string }[] {
  return EXERCISES.flatMap((move) => {
    if (type && !SLOTS[type].flat().includes(move.id)) return [];
    const why = blockedBy(move, profile);
    return why ? [{ name: move.name, why }] : [];
  });
}

function pushUpVariant(profile: Profile): PushUpVariant {
  if (profile.experience === 'regular') return 'full';
  // On the knees they would carry the weight of the body.
  const hasKneePain = profile.injuries.some(({ area, cleared }) => area === 'knee' && !cleared);
  return hasKneePain || (profile.experience === 'new' && isHeavy(profile)) ? 'wall' : 'knee';
}

/** The moves for one workout. Pass the person's workouts so that targets follow from their logs. */
export function pickMoves(profile: Profile, type: WorkoutType, workouts: readonly Workout[] = []): PlannedMove[] {
  const count = profile.experience === 'regular' ? 5 : 4;
  const picked: Exercise[] = [];
  const takeFirst = (ids: string[]) => {
    for (const id of ids) {
      const move = EXERCISES.find((exercise) => exercise.id === id);
      // One kind of squat is enough for a day.
      const isSecondSquat = id === 'squat' && picked.some((other) => other.id === 'goblet_squat');
      if (move && !picked.includes(move) && !isSecondSquat && !blockedBy(move, profile)) {
        picked.push(move);
        return;
      }
    }
  };
  for (const slot of SLOTS[type].slice(0, count)) takeFirst(slot);
  for (const id of FILL) if (picked.length < count) takeFirst([id]);

  return picked.map((move) => {
    const variant = move.id === 'push_up' ? pushUpVariant(profile) : undefined;
    const [baseSets, baseAmount] = move.base[profile.experience];
    const { sets, amount } = targetFromLogs(workouts, move, variant) ?? { sets: baseSets, amount: baseAmount };
    return {
      exerciseId: move.id,
      ...(variant && { variant }),
      sets,
      ...(move.measure === 'hold' ? { holdSeconds: amount } : { reps: amount }),
      eachSide: move.eachSide,
      ...(move.type === 'resistance' && profile.loadKg !== undefined && { weightKg: profile.loadKg }),
    };
  });
}

function usableType(type: WorkoutType, profile: Profile): WorkoutType {
  const equipped = RESISTANCE_EQUIPMENT.some((item) => profile.equipment.includes(item));
  return type === 'resistance' && !equipped ? 'calisthenics' : type;
}

/**
 * The type for a day. Walks through the training days of the week from Monday, with the next type of the goal for each.
 * Two strength days are never neighbours: the second one becomes yoga, and its type waits for the next training day.
 */
export function typeFor(profile: Profile, date: LocalDate): WorkoutType {
  const isRest = (day: number) => profile.restDays.some((rest) => rest === day);
  const sequence = SEQUENCES[profile.goals[0]];
  let used = 0;
  let isAfterStrength = false;
  let type: WorkoutType = 'yoga';
  for (let day = 1; day <= weekday(date); day++) {
    if (isRest(day)) {
      isAfterStrength = false;
      continue;
    }
    const wanted = sequence[used % sequence.length];
    // Each week starts afresh, so a Sunday also looks at the Monday after it.
    const isBeforeMonday = day === 7 && !isRest(1);
    type = wanted !== 'yoga' && (isAfterStrength || isBeforeMonday) ? 'yoga' : wanted;
    if (type === wanted) used++;
    isAfterStrength = type !== 'yoga';
  }
  return usableType(type, profile);
}

/** Workouts that keep their type whatever changes in the profile: today's, and what was agreed to or trained. */
const keepsType = (workout: Workout, today: LocalDate): boolean =>
  workout.state === 'planned' ? workout.date === today : workout.state !== 'skipped';

/** The type for a day beside the workouts that keep theirs. Next to a strength day of those it is yoga. */
function typeBeside(profile: Profile, date: LocalDate, workouts: readonly Workout[], today: LocalDate): WorkoutType {
  const isAfterOrBefore = workouts.some((other) => other.type !== 'yoga' && keepsType(other, today)
    && (other.date === addDays(date, 1) || other.date === addDays(date, -1)));
  return isAfterOrBefore ? 'yoga' : typeFor(profile, date);
}

const startsWithPt = (profile: Profile, items: PlannedMove[]): boolean =>
  profile.experience !== 'regular'
  && items.some((item) => item.exerciseId === 'push_up' && item.variant !== 'wall');

/**
 * Whether a workout takes its day. One closed for a rest day or an injury does not, so the day fills again
 * once that is gone. The exception is `pain` today, so that a report never leads to a new workout the same day.
 */
function takesDay(workout: Workout, today: LocalDate): boolean {
  if (workout.state !== 'skipped') return true;
  if (workout.reason === 'pain') return workout.date === today;
  return workout.reason !== 'no_slot';
}

/**
 * Gives one workout other moves of the chosen type. Possible until its first set. Without anything to lift,
 * resistance becomes calisthenics.
 */
export function changeType(doc: UserDoc, { workoutId, type }: { workoutId: Id; type: WorkoutType }): UserDoc {
  const { profile } = doc;
  if (!profile) throw new DomainError('PROFILE_NEEDED');
  const workout = doc.workouts.find((item) => item.id === workoutId);
  if (!workout) throw new DomainError('NOT_FOUND');
  const isOpen = ['planned', 'confirmed', 'in_progress'].includes(workout.state);
  if (!isOpen || doc.sets.some((set) => set.workoutId === workoutId)) throw new DomainError('WORKOUT_CLOSED');
  const usable = usableType(type, profile);
  if (usable === workout.type) return doc;
  const items = pickMoves(profile, usable, doc.workouts);
  const changed: Workout = { ...workout, type: usable, items, virtualPt: startsWithPt(profile, items) };
  return { ...doc, workouts: doc.workouts.map((item) => item === workout ? changed : item) };
}

/** Opens a workout for training. Opening it again changes nothing. */
export function startWorkout(doc: UserDoc, ctx: Ctx, { workoutId, virtualPt }: { workoutId: Id; virtualPt: boolean }): UserDoc {
  const workout = doc.workouts.find((item) => item.id === workoutId);
  if (!workout) throw new DomainError('NOT_FOUND');
  if (workout.state === 'in_progress') return doc;
  assertWorkoutTransition(workout.state, 'in_progress');
  assertDayHasCome(doc, workout, ctx.now);
  assertRested(doc, ctx.now, ctx.now);
  const started: Workout = { ...workout, state: 'in_progress', virtualPt };
  return { ...doc, workouts: doc.workouts.map((item) => item === workout ? started : item) };
}

/** Adds the missing workouts, and their calls if the user agreed to calls, for the next seven days. */
export function fillPlan(doc: UserDoc, ctx: Ctx): UserDoc {
  const { profile } = doc;
  if (!profile) return doc;
  const today = localDate(ctx.now, profile.timeZone);
  const workouts: Workout[] = [];
  const calls: Call[] = [];

  for (let ahead = 0; ahead < LIMITS.planDays; ahead++) {
    const date = addDays(today, ahead);
    if (profile.restDays.includes(weekday(date))) continue;
    if (doc.workouts.some((workout) => workout.date === date && takesDay(workout, today))) continue;
    const startAt = toInstant(date, profile.workoutTime, profile.timeZone);
    if (startAt <= ctx.now || (doc.restUntil && startAt < doc.restUntil)) continue;
    const type = typeBeside(profile, date, doc.workouts, today);
    const items = pickMoves(profile, type, doc.workouts);
    if (items.length === 0) continue;
    const workout: Workout = {
      id: ctx.newId(), date, startAt, state: 'planned', type, items,
      virtualPt: startsWithPt(profile, items), createdAt: ctx.now,
    };
    workouts.push(workout);
    if (doc.consents.calls?.granted) calls.push(...callsFor(workout, profile, ctx, doc.restUntil));
  }
  if (workouts.length === 0) return doc;
  return { ...doc, workouts: [...doc.workouts, ...workouts], calls: [...doc.calls, ...calls] };
}

/**
 * Fits the workouts from today on to a changed profile, then fills the plan. `doc` holds the new profile and
 * `before` is the old one. New rest days or another main goal also give `planned` workouts from tomorrow on their type again. Rest days
 * and times are only applied where they differ from `before`, so a pain report does not undo a day or time the user
 * chose. It is null when there was no profile before.
 */
export function rebuildPlan(doc: UserDoc, ctx: Ctx, before: Profile | null): UserDoc {
  const { profile } = doc;
  if (!profile) return doc;
  const today = localDate(ctx.now, profile.timeZone);
  const newRestDays = before ? profile.restDays.filter((day) => !before.restDays.includes(day)) : [];
  const hasNewWeek = !!before && [1, 2, 3, 4, 5, 6, 7].some((day) =>
    before.restDays.some((rest) => rest === day) !== profile.restDays.some((rest) => rest === day));
  const hasNewGoal = !!before && before.goals[0] !== profile.goals[0];
  const changed = (...keys: (keyof Profile)[]) => !!before && keys.some((key) => before[key] !== profile[key]);
  const newStart = changed('workoutTime', 'timeZone');
  const newCallTimes = newStart || changed('callTime', 'reminderMinutes');

  let calls = doc.calls;
  const close = (workout: Workout, reason: 'no_slot' | 'pain'): Workout => {
    calls = cancelCalls(calls, workout.id);
    return { ...workout, state: 'skipped', reason };
  };

  const workouts = doc.workouts.map((workout): Workout => {
    if ((workout.state !== 'planned' && workout.state !== 'confirmed') || workout.date < today) return workout;
    if (newRestDays.includes(weekday(workout.date))) return close(workout, 'no_slot');
    // Other rest days, and the order of another goal, make other neighbours. What the person agreed to, and today's workout, stay as they are.
    const isOpen = (hasNewWeek || hasNewGoal) && workout.state === 'planned' && workout.date > today;
    const type = isOpen ? typeBeside(profile, workout.date, doc.workouts, today) : usableType(workout.type, profile);
    const items = pickMoves(profile, type, doc.workouts);
    if (items.length === 0) return close(workout, 'pain');   // only injuries can block every move

    let { startAt } = workout;
    if (newStart && workout.state === 'planned') {
      const wanted = toInstant(workout.date, profile.workoutTime, profile.timeZone);
      const isPossible = wanted > ctx.now && (!doc.restUntil || wanted >= doc.restUntil);
      if (isPossible) startAt = wanted;                      // otherwise it keeps the old time
    }
    const next: Workout = { ...workout, startAt, type, items, virtualPt: startsWithPt(profile, items) };
    if (newCallTimes && doc.consents.calls?.granted) calls = retimeCalls(calls, next, profile, ctx, doc.restUntil);
    return next;
  });
  return fillPlan({ ...doc, workouts, calls }, ctx);
}
