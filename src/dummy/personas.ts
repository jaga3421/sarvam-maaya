import type { Ctx } from '@/domain/ctx';
import { justDone } from '@/domain/demo';
import { confirmLog } from '@/domain/log';
import { recordSet } from '@/domain/mistakes';
import { changeType, fillPlan, pickMoves } from '@/domain/plan';
import { addDays, addMinutes, localDate, localTime, roundUp, toInstant, weekday } from '@/domain/time';
import type {
  Instant, LocalDate, LogEntry, OwnMove, PersonaId, PlanDay, PlannedMove, Profile, SetResult, UserDoc, Workout, WorkoutType,
} from '@/domain/types';

// All people here are invented.

const TIME_ZONE = 'Asia/Kolkata';
const WORKOUT_TIME = '19:00';
const CALL_TIME = '18:30';

type Day = [daysBefore: number, type: WorkoutType, end: 'done' | 'skipped'];
interface Sample { person: Partial<Profile>; heightCm: number; weightKg: number; days: Day[]; /** The weeks before those, for the page that looks back. */ before?: Day[]; hasShallowPushUps: boolean }

const ASHA: Partial<Profile> = {
  displayName: 'Asha', language: { code: 'ta', mix: true }, experience: 'new', loadKg: 3, food: 'veg', weeklyGoal: 6,
  bornOn: '1998-05-05', callAfterMinutes: 60,
};
const RAVI: Partial<Profile> = {
  displayName: 'Ravi', language: { code: 'en', mix: false }, experience: 'returning', loadKg: 10, food: 'non_veg', weeklyGoal: 6,
  bornOn: '1998-05-05', callAfterMinutes: 60,
};

/** Oldest day first. The day four before is a rest day. */
const SAMPLES: Record<Exclude<PersonaId, 'fresh_start' | 'after_abs_day'>, Sample> = {
  sample_beginner: {
    person: ASHA, heightCm: 162, weightKg: 64, hasShallowPushUps: true,
    days: [[6, 'calisthenics', 'done'], [5, 'resistance', 'done'], [3, 'calisthenics', 'done'], [2, 'resistance', 'done'], [1, 'calisthenics', 'done']],
    before: [
      [24, 'calisthenics', 'done'], [23, 'yoga', 'done'], [22, 'resistance', 'skipped'], [21, 'calisthenics', 'done'], [20, 'yoga', 'done'], [19, 'resistance', 'skipped'],
      [17, 'calisthenics', 'done'], [16, 'yoga', 'done'], [15, 'resistance', 'done'], [14, 'yoga', 'done'], [13, 'calisthenics', 'done'], [12, 'resistance', 'skipped'],
      [10, 'yoga', 'done'], [9, 'calisthenics', 'done'], [8, 'resistance', 'done'], [7, 'yoga', 'skipped'],
    ],
  },
  skipped_yesterday: {
    person: RAVI, heightCm: 174, weightKg: 72, hasShallowPushUps: true,
    days: [[6, 'resistance', 'done'], [5, 'calisthenics', 'done'], [3, 'resistance', 'done'], [2, 'calisthenics', 'done'], [1, 'resistance', 'skipped']],
    before: [
      [24, 'resistance', 'done'], [23, 'calisthenics', 'done'], [22, 'yoga', 'done'], [21, 'resistance', 'skipped'], [20, 'calisthenics', 'done'], [19, 'yoga', 'done'],
      [17, 'resistance', 'done'], [16, 'calisthenics', 'skipped'], [15, 'yoga', 'done'], [14, 'resistance', 'done'], [13, 'calisthenics', 'done'], [12, 'yoga', 'done'],
      [10, 'resistance', 'skipped'], [9, 'calisthenics', 'done'], [8, 'yoga', 'done'], [7, 'resistance', 'skipped'],
    ],
  },
  not_a_beginner: {
    person: {
      displayName: 'Ravi', language: { code: 'en', mix: false }, experience: 'regular', loadKg: 10, food: 'non_veg', weeklyGoal: 5,
    },
    heightCm: 174, weightKg: 72, hasShallowPushUps: false,
    days: [[5, 'resistance', 'done'], [3, 'calisthenics', 'done'], [2, 'resistance', 'done'], [1, 'calisthenics', 'done']],
  },
};

/** A private copy of a sample person. Every date is counted from now, so nothing goes stale. */
export function buildPersona(id: PersonaId, ctx: Ctx): UserDoc {
  const empty: UserDoc = {
    schema: 1, version: 1, userId: ctx.newId(), kind: 'fresh', persona: id, createdAt: ctx.now, profile: null, consents: {},
    workouts: [], sets: [], mistakes: [], calls: [], devices: [],
  };
  if (id === 'fresh_start') return empty;
  if (id === 'after_abs_day') return afterAbsDay(empty, ctx);

  const { person, heightCm, weightKg, days, before = [], hasShallowPushUps } = SAMPLES[id];
  const today = localDate(ctx.now, TIME_ZONE);
  // In the evening it starts an hour from now, so that "today at …" can still be tried. It stays today until midnight,
  // because only a workout of today can be done now, and the call after a workout belongs to one of today.
  const inAnHour = roundUp(addMinutes(ctx.now, 60), 5);
  const lastMinute = toInstant(today, '23:59', TIME_ZONE);
  const isEvening = localTime(ctx.now, TIME_ZONE) >= '18:00';
  const startAt = isEvening ? earlier(inAnHour, lastMinute) : undefined;
  // The call comes half an hour before that, and never at a time that has passed.
  const halfAnHourBefore = startAt && addMinutes(startAt, -30);
  const callAt = halfAnHourBefore && (halfAnHourBefore < ctx.now ? earlier(roundUp(ctx.now, 1), lastMinute) : halfAnHourBefore);

  const profile: Profile = {
    displayName: '', timeZone: TIME_ZONE, language: { code: 'en', mix: false }, experience: 'new',
    equipment: ['mat', 'dumbbells'], workoutTime: WORKOUT_TIME, callTime: callAt ? localTime(callAt, TIME_ZONE) : CALL_TIME, restDays: [weekday(addDays(today, 3))],
    weeklyGoal: 4, goals: ['strength'], injuries: [], food: 'none', reminderMinutes: 30,
    measurements: [{ date: addDays(today, -7), heightCm, weightKg }], adultConfirmed: true, ...person,
  };

  let doc: UserDoc = { ...empty, kind: 'sample', profile };
  const newestPushUps = days.filter(([, type, end]) => type === 'calisthenics' && end === 'done').at(-1);
  for (const day of days) {
    const [daysBefore, type, end] = day;
    const workout = newWorkout(ctx, doc, profile, addDays(today, -daysBefore), type);
    if (hasShallowPushUps && day === newestPushUps) {
      workout.items = workout.items.map((item) => item.exerciseId === 'push_up' ? { ...item, sets: 2, reps: 10 } : item);
      doc = finish(recordSet(add(doc, workout), ctx, shallowPushUps(ctx, workout)), ctx, workout);
    } else if (end === 'done') {
      doc = finish(add(doc, workout), ctx, workout);
    } else {
      doc = add(doc, { ...workout, state: 'skipped', reason: 'day_passed' });
    }
  }

  const planned = fillPlan(add(doc, newWorkout(ctx, doc, profile, today, 'calisthenics', startAt)), ctx);
  // Today always has push-ups, whatever the week says, so tomorrow must not be a second strength day beside it.
  const tomorrow = planned.workouts.find(({ date }) => date === addDays(today, 1));
  const changed = tomorrow ? changeType(planned, { workoutId: tomorrow.id, type: 'yoga' }) : planned;
  // Put in last, so that the older weeks change nothing about the plan from today on.
  const older = before.map(([daysBefore, type, end]): Workout => {
    const alone: UserDoc = { ...empty, kind: 'sample', profile };
    const workout = newWorkout(ctx, alone, profile, addDays(today, -daysBefore), type);
    return end === 'done' ? finish(add(alone, workout), ctx, workout).workouts.find((one) => one.id === workout.id)!
      : { ...workout, state: 'skipped', reason: 'day_passed' };
  });
  const week: UserDoc = { ...changed, workouts: [...older, ...changed.workouts] };
  // The settings show one workout time and one call time. In the evening both are the ones of today, so the call never
  // seems to come after the workout. The other days keep their planned time.
  return startAt ? { ...week, profile: { ...profile, workoutTime: localTime(startAt, TIME_ZONE) } } : week;
}

const move = (exerciseId: string, amount: number, weightKg?: number): OwnMove =>
  ({ exerciseId, sets: 3, ...(exerciseId === 'plank' ? { holdSeconds: amount } : { reps: amount }), ...(weightKg !== undefined && { weightKg }) });
/** A plan of their own, because only its days have names. */
const THREE_DAYS: PlanDay[] = [
  { name: 'Abs day', items: [move('crunch', 15), move('plank', 30), move('leg_raise', 10)] },
  { name: 'Push day', items: [move('push_up', 10), move('floor_press', 10, 6), move('shoulder_press', 8, 6)] },
  { name: 'Leg day', items: [move('squat', 12), move('reverse_lunge', 8), move('goblet_squat', 10, 6)] },
];

/**
 * For the short call: today was abs day, which is done and has no numbers yet, and tomorrow is push day. There is no rest
 * day, so this holds on every day and at every hour.
 */
function afterAbsDay(empty: UserDoc, ctx: Ctx): UserDoc {
  const today = localDate(ctx.now, TIME_ZONE);
  const profile: Profile = {
    displayName: 'Meera', timeZone: TIME_ZONE, language: { code: 'en', mix: false }, experience: 'regular',
    equipment: ['mat', 'dumbbells'], loadKg: 6, workoutTime: WORKOUT_TIME, callTime: '08:00', restDays: [], weeklyGoal: 5, goals: ['strength'],
    injuries: [], food: 'egg', reminderMinutes: 30, measurements: [{ date: addDays(today, -7), heightCm: 165, weightKg: 60 }], adultConfirmed: true,
  };
  // The plan as it would have been made at the start of each day. Then its days are finished one after the other.
  const since = addDays(today, -THREE_DAYS.length);
  const start: Ctx = { ...ctx, now: toInstant(since, '00:00', TIME_ZONE) };
  let doc = fillPlan({ ...empty, kind: 'sample', profile, ownPlan: { days: THREE_DAYS, since } }, start);
  for (const workout of doc.workouts.filter(({ date }) => date < today)) doc = finish(doc, ctx, workout);
  const done = (workout: Workout): Workout => (workout.date === today ? { ...workout, state: 'done', ...justDone(ctx.now, TIME_ZONE) } : workout);
  return fillPlan({ ...doc, workouts: doc.workouts.map((workout) => ({ ...done(workout), createdAt: empty.createdAt })) }, ctx);
}

const earlier = (one: Instant, other: Instant): Instant => (one < other ? one : other);
const add = (doc: UserDoc, workout: Workout): UserDoc => ({ ...doc, workouts: [...doc.workouts, workout] });

function newWorkout(ctx: Ctx, doc: UserDoc, profile: Profile, date: LocalDate, type: WorkoutType, at?: Instant): Workout {
  const items = pickMoves(profile, type, doc.workouts);
  return {
    id: ctx.newId(), date, startAt: at ?? toInstant(date, WORKOUT_TIME, TIME_ZONE), state: 'planned', type, items,
    virtualPt: profile.experience !== 'regular' && items.some((item) => item.exerciseId === 'push_up'),
    createdAt: doc.createdAt,
  };
}

/** Logs every planned set, 40 minutes after the start. */
function finish(doc: UserDoc, ctx: Ctx, workout: Workout): UserDoc {
  const then: Ctx = { ...ctx, now: addMinutes(workout.startAt, 40) };
  const log = { entries: workout.items.map(asPlanned), felt: 'right' as const, source: 'typed' as const };
  return confirmLog(doc, then, { workoutId: workout.id, log }).doc;
}

function asPlanned({ exerciseId, variant, sets, reps, holdSeconds, weightKg }: PlannedMove): LogEntry {
  const amount = reps === undefined ? { holdSeconds } : { reps };
  const set = { ...amount, ...(weightKg !== undefined && { weightKg }) };
  return { exerciseId, ...(variant && { variant }), sets: Array.from({ length: sets }, () => ({ ...set })) };
}

/** Ten push-ups on the knees. The third, sixth and ninth are not deep enough. */
function shallowPushUps(ctx: Ctx, workout: Workout): SetResult {
  return {
    id: ctx.newId(), workoutId: workout.id, exerciseId: 'push_up', variant: 'knee', source: 'simulated', reps: 10,
    startedAt: addMinutes(workout.startAt, 2), endedAt: addMinutes(workout.startAt, 3), faultyReps: {},
    perRep: Array.from({ length: 10 }, (_, index) => {
      const isShallow = (index + 1) % 3 === 0;
      return { index, angles: { elbow: isShallow ? 118 : 92 }, faults: isShallow ? ['pushup.shallow' as const] : [] };
    }),
  };
}
