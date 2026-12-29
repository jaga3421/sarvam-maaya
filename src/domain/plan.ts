import { callsFor, cancelCalls, retimeCalls } from './calls';
import type { Ctx } from './ctx';
import { DomainError } from './errors';
import { EXERCISES } from './library/exercises';
import { hasAny, TO_LIFT } from './library/owned';
import type { Exercise } from './library/types';
import { LIMITS } from './limits';
import { assertRested } from './rest';
import { ofOwnPlan, targetFromLogs } from './targets';
import { addDays, localDate, toInstant, weekday } from './time';
import { assertDayHasCome, assertWorkoutTransition } from './transitions';
import type {
  Call, Equipment, Goal, Id, LocalDate, OwnPlan, PlanDay, PlannedMove, Profile, PushUpVariant, UserDoc, Workout, WorkoutType,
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
    ['leg_press', 'goblet_squat', 'squat'], ['seated_row', 'bent_over_row', 'curl'], ['machine_chest_press', 'floor_press', 'push_up'],
    ['lat_pulldown', 'curl', 'glute_bridge'], ['leg_curl', 'shoulder_press', 'plank'],
  ],
};
export const FILL = ['glute_bridge', 'cat_cow', 'squat', 'tree_pose', 'childs_pose', 'plank', 'downward_dog'];

const SEQUENCES: Record<Goal, WorkoutType[]> = {
  strength: ['calisthenics', 'resistance'],
  stamina: ['calisthenics', 'yoga', 'calisthenics', 'resistance'],
  mobility: ['yoga', 'calisthenics', 'yoga', 'resistance'],
  habit: ['calisthenics', 'yoga', 'resistance'],
};
const EQUIPMENT_NAMES: Record<Equipment, string> = {
  mat: 'a mat', chair: 'a chair', dumbbells: 'dumbbells', band: 'a band', bottles_backpack: 'bottles and a backpack', gym: 'a gym',
};

const isMachine = ({ equipment }: Exercise): boolean => equipment.length === 1 && equipment[0] === 'gym';

/** Without a weight we choose the gentle moves. */
const isHeavy = (profile: Profile): boolean =>
  (profile.measurements.at(-1)?.weightKg ?? LIMITS.joinedMoveWeightKg) >= LIMITS.joinedMoveWeightKg;

/** Why this person does not get this move, in words for them, or undefined if they may have it. */
export function blockedBy(move: Exercise, profile: Profile): string | undefined {
  const open = profile.injuries.filter((item) => !item.cleared);
  if (open.some((item) => item.exerciseId === move.id)) return 'You told us this one hurts';
  const injury = open.find((item) => move.loads.includes(item.area));
  if (injury) return `You told us your ${injury.area} hurts`;
  if (move.level > (profile.experience === 'new' ? 1 : 2)) return 'For later: a harder move';
  if (move.id === 'reverse_lunge' && isHeavy(profile)) return 'For later: a harder move';
  if (move.equipment.length > 0 && !hasAny(profile.equipment, move.equipment)) {
    return `Needs ${EQUIPMENT_NAMES[move.equipment[0]]}`;
  }
  return undefined;
}

/** Moves this person does not get, with the reason. With a type, only the moves that type would use. */
export function leftOut(profile: Profile, type?: WorkoutType): { name: string; why: string }[] {
  return EXERCISES.flatMap((move) => {
    // Somebody who trains at home does not miss machines.
    if (isMachine(move) && !profile.equipment.includes('gym')) return [];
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
      const isSecondSquat = id === 'squat' && picked.some((other) => other.id === 'goblet_squat' || other.id === 'leg_press');
      if (move && !picked.includes(move) && !isSecondSquat && !blockedBy(move, profile)) {
        picked.push(move);
        return;
      }
    }
  };
  for (const slot of SLOTS[type].slice(0, count)) takeFirst(slot);
  for (const id of FILL) if (picked.length < count) takeFirst([id]);

  return picked.map((move) => {
    const [sets, amount] = move.base[profile.experience];
    return planned(move, profile, workouts, { sets, amount });
  });
}

/** One move for this person. `first` counts until there is a log to go by. */
function planned(
  move: Exercise, profile: Profile, workouts: readonly Workout[], first: { sets: number; amount: number },
  weightKg = profile.equipment.includes('gym') ? undefined : profile.loadKg,
): PlannedMove {
  const variant = move.id === 'push_up' ? pushUpVariant(profile) : undefined;
  const { sets, amount, weightKg: used = weightKg } = { weightKg: undefined, ...(targetFromLogs(workouts, move, variant) ?? first) };
  return {
    exerciseId: move.id,
    ...(variant && { variant }),
    sets,
    ...(move.measure === 'hold' ? { holdSeconds: amount } : { reps: amount }),
    eachSide: move.eachSide,
    ...(move.type === 'resistance' && used !== undefined && { weightKg: used }),
  };
}

const moveOf = (id: string): Exercise | undefined => EXERCISES.find((move) => move.id === id);

/** Of a day of the own plan, the moves this person may do now. An injury can take a move out, and its end brings it back. */
function ownMoves(day: PlanDay, profile: Profile, workouts: readonly Workout[]): PlannedMove[] {
  return day.items.flatMap(({ exerciseId, sets, reps, holdSeconds, weightKg }) => {
    const move = moveOf(exerciseId);
    if (!move || blockedBy(move, profile)) return [];
    const amount = (move.measure === 'hold' ? holdSeconds : reps) ?? move.base[profile.experience][1];
    return [planned(move, profile, workouts, { sets, amount }, weightKg)];
  });
}

function ownType(items: PlannedMove[]): WorkoutType {
  const moves = items.map(({ exerciseId }) => moveOf(exerciseId));
  if (moves.some((move) => move && move.equipment.length > 0)) return 'resistance';
  return moves.every((move) => move?.type === 'yoga') ? 'yoga' : 'calisthenics';
}

/** The day of the own plan whose turn it is: the training days since its start, counted round. */
function turnOf({ days, since }: OwnPlan, profile: Profile, date: LocalDate): number {
  let turn = 0;
  for (let day = since; day < date; day = addDays(day, 1)) if (!profile.restDays.includes(weekday(day))) turn++;
  return turn % days.length;
}

/** `standsFor`: Maaya's workout for a day of the own plan that has no allowed move now. */
type Content = Pick<Workout, 'type' | 'items' | 'ownDay'> & { standsFor?: number };

/** What to train on a date. The own plan comes first. A day of it without any allowed move is Maaya's. */
function contentFor(doc: UserDoc, profile: Profile, date: LocalDate, today: LocalDate, first: LocalDate | undefined, turn?: number): Content {
  const { ownPlan, workouts } = doc;
  const ownDay = ownPlan && (turn ?? turnOf(ownPlan, profile, date));
  if (ownPlan && ownDay !== undefined) {
    const items = ownMoves(ownPlan.days[ownDay] ?? { items: [] }, profile, ofOwnPlan(doc));
    if (items.length > 0) return { type: ownType(items), items, ownDay };
  }
  const type = typeBeside(profile, date, workouts, today, first);
  return { type, items: pickMoves(profile, type, workouts), ...(ownDay !== undefined && { standsFor: ownDay }) };
}

/**
 * Remembers which workouts stand in for a day of the own plan, so that the day can come back. One that the person agreed
 * to, began or changed is no longer among them. Beside a strength day a stand-in is yoga.
 */
function withStandIns(doc: UserDoc, profile: Profile, found: Record<Id, number>): UserDoc {
  const { ownPlan } = doc;
  if (!ownPlan) return doc;
  const { standIns: before = {}, ...plan } = ownPlan;
  const isStandIn = ({ id, state }: Workout) => state === 'planned' && found[id] !== undefined;
  const standIns = Object.fromEntries(doc.workouts.filter(isStandIn).map(({ id }) => [id, found[id]!]));
  const isStrength = (workout: Workout) => workout.type !== 'yoga' && isOnItsDay(workout) && !isStandIn(workout);
  const strength = new Set(doc.workouts.filter(isStrength).map(({ date }) => date));

  let isChanged = false;
  const workouts = doc.workouts.map((workout): Workout => {
    if (!isStandIn(workout) || workout.type === 'yoga') return workout;
    if (!strength.has(addDays(workout.date, 1)) && !strength.has(addDays(workout.date, -1))) return workout;
    const items = pickMoves(profile, 'yoga', doc.workouts);
    if (items.length === 0) return workout;
    isChanged = true;
    return withContent(workout, profile, { type: 'yoga', items });
  });
  const ids = Object.keys(standIns);
  const isSame = ids.length === Object.keys(before).length && ids.every((id) => before[id] === standIns[id]);
  if (isSame && !isChanged) return doc;
  return { ...doc, workouts, ownPlan: { ...plan, ...(ids.length > 0 && { standIns }) } };
}

const VARIANTS: PushUpVariant[] = ['wall', 'knee', 'full'];

/**
 * What stays of a workout after the profile changed. From the own plan: what was agreed, without what the person may no
 * longer do, and never harder. From Maaya's, or if nothing is left: fresh moves of the same type.
 */
function agreedContent(doc: UserDoc, profile: Profile, workout: Workout): Content {
  const items = workout.ownDay === undefined ? [] : workout.items.flatMap((item): PlannedMove[] => {
    const move = moveOf(item.exerciseId);
    if (!move || blockedBy(move, profile)) return [];
    const variant = pushUpVariant(profile);
    return [item.variant && VARIANTS.indexOf(variant) < VARIANTS.indexOf(item.variant) ? { ...item, variant } : item];
  });
  if (items.length > 0) return { type: ownType(items), items, ownDay: workout.ownDay };
  const type = usableType(workout.type, profile);
  return { type, items: pickMoves(profile, type, doc.workouts) };
}

/** Gives a workout other moves and keeps everything else. */
function withContent(workout: Workout, profile: Profile, { type, items, ownDay }: Content): Workout {
  const { ownDay: _, ...rest } = workout;
  return { ...rest, type, items, virtualPt: startsWithPt(profile, items), ...(ownDay !== undefined && { ownDay }) };
}

/**
 * Puts the person's own plan in the place of Maaya's, or goes back with null. Only workouts that are planned from today
 * on change. What the person agreed to, began or closed stays as it is.
 */
export function setOwnPlan(doc: UserDoc, ctx: Ctx, days: PlanDay[] | null): UserDoc {
  const { profile } = doc;
  if (!profile) throw new DomainError('PROFILE_NEEDED');
  const { ownPlan: before, ...rest } = doc;
  if (!days && !before) return doc;
  if (days?.every((day) => ownMoves(day, profile, []).length === 0)) throw new DomainError('INVALID_INPUT', { fields: ['days'] });

  const today = localDate(ctx.now, profile.timeZone);
  const isOpen = ({ state, date }: Workout) => state === 'planned' && date >= today;
  // The first workout that can still change is the first day of the plan.
  const since = doc.workouts.filter(isOpen).map(({ date }) => date).sort()[0] ?? addDays(today, 1);
  const base: UserDoc = days ? { ...rest, ownPlan: { days, since } } : rest;

  // Going back leaves alone what was Maaya's already, such as a workout whose type the person chose.
  const wasOwn = ({ id, ownDay }: Workout) => ownDay !== undefined || before?.standIns?.[id] !== undefined;
  const changes = (workout: Workout) => isOpen(workout) && (!!days || wasOwn(workout));
  // Those that change are no neighbours to go by. All others stay, so they count like agreed ones.
  const kept: UserDoc = { ...base, workouts: base.workouts.filter((workout) => !changes(workout))
    .map((workout): Workout => (workout.state === 'planned' ? { ...workout, state: 'confirmed' } : workout)) };

  let { calls } = doc;
  const first = firstDay(doc.workouts);
  const standIns: Record<Id, number> = {};
  const workouts = doc.workouts.map((workout): Workout => {
    if (!changes(workout)) return workout;
    const content = contentFor(kept, profile, workout.date, today, first);
    if (content.standsFor !== undefined) standIns[workout.id] = content.standsFor;
    const next = withContent(workout, profile, content);
    if (next.items.length > 0) return next;
    calls = cancelCalls(calls, workout.id);
    return { ...workout, state: 'skipped', reason: 'pain' };
  });
  return fillPlan(withStandIns({ ...base, workouts, calls }, profile, standIns), ctx);
}

/** The moves of the own plan that this workout leaves out, with the reason, or null if it is not from the own plan. */
export function leftOutOfOwn({ ownPlan }: UserDoc, profile: Profile, workout: Workout): { name: string; why: string }[] | null {
  if (workout.ownDay === undefined) return null;
  const day = ownPlan?.days[workout.ownDay]?.items ?? [];
  // One that was agreed before the plan changed belongs to a day we no longer have.
  if (!workout.items.every((item) => day.some(({ exerciseId }) => exerciseId === item.exerciseId))) return [];
  return day.flatMap(({ exerciseId }) => {
    const move = moveOf(exerciseId);
    const why = move && blockedBy(move, profile);
    return why ? [{ name: move.name, why }] : [];
  });
}

function usableType(type: WorkoutType, profile: Profile): WorkoutType {
  return type === 'resistance' && !hasAny(profile.equipment, TO_LIFT) ? 'calisthenics' : type;
}

/** Somebody who goes to a gym to get stronger begins with the machines. */
function sequenceOf({ goals: [goal], equipment }: Profile): WorkoutType[] {
  return goal === 'strength' && equipment.includes('gym') ? ['resistance', 'calisthenics'] : SEQUENCES[goal];
}

/**
 * The type for a day. Walks through the training days of the week from Monday, with the next type of the goal for each.
 * Two strength days are never neighbours: the second one becomes yoga, and its type waits for the next training day.
 * The very first workout has the main type of the goal, whatever day it is, so in its week the walk begins there.
 */
export function typeFor(profile: Profile, date: LocalDate, first?: LocalDate): WorkoutType {
  const isRest = (day: number) => profile.restDays.some((rest) => rest === day);
  const sequence = sequenceOf(profile);
  let used = 0;
  const monday = addDays(date, 1 - weekday(date));
  const start = first !== undefined && first > monday && first <= date ? weekday(first) : 1;
  let isAfterStrength = first === addDays(monday, -1) && sequence[0] !== 'yoga';
  let type: WorkoutType = 'yoga';
  for (let day = start; day <= weekday(date); day++) {
    if (isRest(day)) {
      isAfterStrength = false;
      continue;
    }
    const wanted = sequence[used % sequence.length];
    // Each week starts afresh, so a Sunday also looks at the Monday after it.
    const isBeforeMonday = day === 7 && date !== first && !isRest(1);
    type = wanted !== 'yoga' && (isAfterStrength || isBeforeMonday) ? 'yoga' : wanted;
    if (type === wanted) used++;
    isAfterStrength = type !== 'yoga';
  }
  return usableType(type, profile);
}

/** Workouts that keep their type whatever changes in the profile: today's, and what was agreed to or trained. */
const keepsType = (workout: Workout, today: LocalDate): boolean =>
  workout.state === 'planned' ? workout.date === today : isOnItsDay(workout);

/** False for one that was closed, and for one that has moved to another day, where its copy counts. */
function isOnItsDay({ state }: Workout): boolean {
  return state !== 'skipped' && state !== 'moved';
}

/** The day of the very first workout. One that a new rest day has closed never was one. */
const firstDay = (workouts: readonly Workout[]): LocalDate | undefined =>
  workouts.filter(({ reason }) => reason !== 'no_slot').map(({ date }) => date).sort()[0];

/** The type for a day beside the workouts that keep theirs. Next to a strength day of those it is yoga. */
function typeBeside(profile: Profile, date: LocalDate, workouts: readonly Workout[], today: LocalDate, first?: LocalDate): WorkoutType {
  // A day can get free before the first workout. That one keeps its type too.
  const isKept = (other: Workout) => keepsType(other, today) || (other.date === first && date < first && isOnItsDay(other));
  const isAfterOrBefore = workouts.some((other) => other.type !== 'yoga' && isKept(other)
    && (other.date === addDays(date, 1) || other.date === addDays(date, -1)));
  return isAfterOrBefore ? 'yoga' : typeFor(profile, date, first);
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
  const changed = withContent(workout, profile, { type: usable, items });
  const { [workoutId]: _, ...standIns } = doc.ownPlan?.standIns ?? {};   // now it is the person's choice
  const workouts = doc.workouts.map((item) => item === workout ? changed : usable === 'yoga' ? item : easyAfter(item, changed.date, doc.workouts, profile));
  return withStandIns({ ...doc, workouts }, profile, standIns);
}

/** The day after a strength day that somebody chose gets the easy type. What they agreed to, and their own plan, stay. */
function easyAfter(workout: Workout, chosen: LocalDate, workouts: Workout[], profile: Profile): Workout {
  if (workout.date !== addDays(chosen, 1) || workout.state !== 'planned' || workout.type === 'yoga' || workout.ownDay !== undefined) return workout;
  const items = pickMoves(profile, 'yoga', workouts);
  return items.length === 0 ? workout : withContent(workout, profile, { type: 'yoga', items });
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
  const standIns = { ...doc.ownPlan?.standIns };
  let first = firstDay(doc.workouts);

  for (let ahead = 0; ahead < LIMITS.planDays; ahead++) {
    const date = addDays(today, ahead);
    if (profile.restDays.includes(weekday(date))) continue;
    if (doc.workouts.some((workout) => workout.date === date && takesDay(workout, today))) continue;
    const startAt = toInstant(date, profile.workoutTime, profile.timeZone);
    if (startAt <= ctx.now || (doc.restUntil && startAt < doc.restUntil)) continue;
    const { standsFor, ...content } = contentFor(doc, profile, date, today, first ?? date);
    if (content.items.length === 0) continue;
    first ??= date;
    const workout: Workout = {
      id: ctx.newId(), date, startAt, state: 'planned', ...content,
      virtualPt: startsWithPt(profile, content.items), createdAt: ctx.now,
    };
    workouts.push(workout);
    if (standsFor !== undefined) standIns[workout.id] = standsFor;
    if (doc.consents.calls?.granted) calls.push(...callsFor(workout, profile, ctx, doc.restUntil));
  }
  const next = workouts.length === 0 ? doc : { ...doc, workouts: [...doc.workouts, ...workouts], calls: [...doc.calls, ...calls] };
  return withStandIns(next, profile, standIns);
}

/**
 * Fits the workouts from today on to a changed profile, then fills the plan. `doc` holds the new profile and
 * `before` is the old one. New rest days, another main goal or a gym also give `planned` workouts from tomorrow on their type
 * again. Rest days and times are only applied where they differ from `before`, so a pain report does not undo a day or
 * time the user chose. It is null when there was no profile before.
 */
export function rebuildPlan(doc: UserDoc, ctx: Ctx, before: Profile | null): UserDoc {
  const { profile } = doc;
  if (!profile) return doc;
  const today = localDate(ctx.now, profile.timeZone);
  const newRestDays = before ? profile.restDays.filter((day) => !before.restDays.includes(day)) : [];
  const hasNewWeek = !!before && [1, 2, 3, 4, 5, 6, 7].some((day) =>
    before.restDays.some((rest) => rest === day) !== profile.restDays.some((rest) => rest === day));
  const hasNewOrder = !!before && (before.goals[0] !== profile.goals[0] || sequenceOf(before).join() !== sequenceOf(profile).join());
  const changed = (...keys: (keyof Profile)[]) => !!before && keys.some((key) => before[key] !== profile[key]);
  const newStart = changed('workoutTime', 'timeZone');
  const newCallTimes = newStart || changed('callTime', 'reminderMinutes', 'callAfterMinutes');

  let calls = doc.calls;
  const close = (workout: Workout, reason: 'no_slot' | 'pain'): Workout => {
    calls = cancelCalls(calls, workout.id);
    return { ...workout, state: 'skipped', reason };
  };

  const isLeft = ({ state, date }: Workout) => (state === 'planned' || state === 'confirmed') && date >= today;
  const isOnNewRestDay = (workout: Workout) => isLeft(workout) && newRestDays.includes(weekday(workout.date));
  // What a new rest day closes is no neighbour to go by.
  const kept: UserDoc = { ...doc, workouts: doc.workouts.filter((workout) => !isOnNewRestDay(workout)) };
  const first = firstDay(kept.workouts);
  const standIns: Record<Id, number> = {};

  const workouts = doc.workouts.map((workout): Workout => {
    if (!isLeft(workout)) return workout;
    if (isOnNewRestDay(workout)) return close(workout, 'no_slot');
    // Other rest days, and the order of another goal, make other neighbours. What the person agreed to, and today's
    // workout, stay as they are.
    const isOpen = (hasNewWeek || (hasNewOrder && !doc.ownPlan)) && workout.state === 'planned' && workout.date > today;
    const turn = workout.ownDay ?? doc.ownPlan?.standIns?.[workout.id];
    const keepsTurn = workout.state === 'planned' && turn !== undefined && !!doc.ownPlan;
    // Only other rest days move the days of the own plan. A goal is for Maaya's plan, and undoes no choice here.
    const content = isOpen || keepsTurn
      ? contentFor(kept, profile, workout.date, today, first, isOpen && hasNewWeek ? undefined : turn) : agreedContent(doc, profile, workout);
    if (content.standsFor !== undefined) standIns[workout.id] = content.standsFor;
    if (content.items.length === 0) return close(workout, 'pain');   // only injuries can block every move

    let { startAt } = workout;
    if (newStart && workout.state === 'planned') {
      const wanted = toInstant(workout.date, profile.workoutTime, profile.timeZone);
      const isPossible = wanted > ctx.now && (!doc.restUntil || wanted >= doc.restUntil);
      if (isPossible) startAt = wanted;                      // otherwise it keeps the old time
    }
    const next = withContent({ ...workout, startAt }, profile, content);
    if (newCallTimes && doc.consents.calls?.granted) calls = retimeCalls(calls, next, profile, ctx, doc.restUntil);
    return next;
  });
  return fillPlan(withStandIns({ ...doc, workouts, calls }, profile, standIns), ctx);
}
