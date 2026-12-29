import type { ExtraField } from './library/sizes';

export type Id = string;                 // lower-case UUID
export type Instant = string;            // UTC, exactly as Date.prototype.toISOString() writes it
export type LocalDate = string;          // 2026-12-26
export type LocalTime = string;          // 07:00, 24-hour
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;   // ISO: Monday is 1

export type WorkoutType = 'calisthenics' | 'yoga' | 'resistance';
export type Equipment = 'mat' | 'chair' | 'dumbbells' | 'band' | 'bottles_backpack' | 'gym';   // a gym has all the others too
export type Goal = 'strength' | 'stamina' | 'mobility' | 'habit';
export type Experience = 'new' | 'returning' | 'regular';     // new and returning are beginners
export type FoodPreference = 'veg' | 'egg' | 'non_veg' | 'vegan' | 'none';
export type BodyArea = 'neck' | 'shoulder' | 'elbow' | 'wrist' | 'back' | 'hip' | 'knee' | 'ankle' | 'other';
export type Felt = 'easy' | 'right' | 'hard';
export type LanguageCode = 'en' | 'hi' | 'ta' | 'te' | 'bn' | 'mr' | 'gu' | 'kn' | 'ml' | 'pa' | 'or' | 'as';
export interface LanguageChoice { code: LanguageCode; mix: boolean }   // Tanglish is { code: 'ta', mix: true }

export type PushUpVariant = 'wall' | 'knee' | 'full';
export type FaultCode =
  | 'pushup.shallow' | 'pushup.hips_sag'
  | 'warrior2.knee_shallow' | 'warrior2.arms_low'
  | 'curl.half_rep' | 'curl.elbow_drift';

export type CallKind = 'pre_workout' | 'reminder' | 'post_workout';
export type CallState = 'scheduled' | 'ringing' | 'in_call' | 'completed' | 'moved' | 'missed' | 'cancelled' | 'failed';
export type WorkoutState = 'planned' | 'confirmed' | 'in_progress' | 'done' | 'moved' | 'skipped';
export type MistakeState = 'open' | 'improving' | 'fixed';
export type EngineKind = 'voice_agent' | 'press_to_talk' | 'scripted';
export type SetSource = 'camera' | 'simulated' | 'voice' | 'typed';
export type PersonaId = 'sample_beginner' | 'skipped_yesterday' | 'fresh_start' | 'not_a_beginner' | 'after_abs_day';

export type Measurement = { date: LocalDate; heightCm: number; weightKg: number } & Partial<Record<ExtraField, number>>;
export interface Injury { id: Id; area: BodyArea; since: LocalDate; cleared: boolean; source: 'setup' | 'call' | 'log' | 'set';
  exerciseId?: string }                 // the move that hurt. For `other` it stays out of every plan until cleared

export interface Profile {
  displayName: string;
  timeZone: string;                      // IANA name, such as Asia/Kolkata
  language: LanguageChoice;
  experience: Experience;
  equipment: Equipment[];                // empty means none
  loadKg?: number;                       // the weight they own, per hand. Not asked with a gym
  workoutTime: LocalTime;                // clock times, so they survive a time-zone change
  callTime: LocalTime;
  restDays: Weekday[];
  weeklyGoal: number;                    // from the setup 7 minus the rest days. An older number stays until the rest days change
  goals: Goal[];                         // the first one steers the plan
  injuries: Injury[];
  food: FoodPreference;
  reminderMinutes: 15 | 30;
  measurements: Measurement[];           // newest last
  adultConfirmed: true;
  // Newer facts. An older profile has none of them, and an older page sends none: saveProfile then keeps the saved ones.
  bornOn?: LocalDate;
  place?: string;                        // where they live. Only in older profiles: no longer asked for or saved
  units?: { height: 'cm' | 'ft'; weight: 'kg' | 'lb'; /** Of the tape measure. Missing means cm. */ size?: 'cm' | 'in' };   // how numbers are shown. Stored are always cm and kg
  callAfterMinutes?: 45 | 60 | 90 | 120; // the call after, counted from the start of the workout. Missing: 60
  handsFree?: boolean;                   // the wish for voice help during the workout
  tourSeen?: true;
}

export interface Consent { granted: boolean; at: Instant }
export interface Consents { calls?: Consent; camera?: Consent; documents?: Consent }

export interface Device {
  id: Id; endpoint: string; keys: { p256dh: string; auth: string };
  platform: 'ios' | 'android' | 'desktop'; createdAt: Instant; lastOkAt?: Instant; failures: number;
  lastStatus?: number;                   // the push service's last answer, 0 for none
}

export interface PlannedMove {
  exerciseId: string; variant?: PushUpVariant; sets: number;
  reps?: number; holdSeconds?: number;   // exactly one of the two
  eachSide: boolean; weightKg?: number;
}
/** A move of the person's own plan. Which push-up it is, and which side, is for our rules to say. */
export interface OwnMove { exerciseId: string; sets: number; reps?: number; holdSeconds?: number; weightKg?: number }
export interface PlanDay { items: OwnMove[]; /** Such as "Push day". */ name?: string }
/** A plan from paper. Its days come in turn on the training days, the first one on the first training day from `since`. */
export interface OwnPlan {
  days: PlanDay[]; since: LocalDate;
  /** Planned workouts that are Maaya's only as long as an injury takes every move of the day: the day, by the workout. */
  standIns?: Record<Id, number>;
}
export interface LoggedSet { reps?: number; holdSeconds?: number; weightKg?: number }
export interface LogEntry { exerciseId: string; variant?: PushUpVariant; sets: LoggedSet[] }
export interface WorkoutLog {
  entries: LogEntry[]; note?: string; felt?: Felt;
  source: 'typed' | 'voice' | 'sets'; confirmedAt: Instant;
}
export interface Workout {
  id: Id; date: LocalDate; startAt: Instant; state: WorkoutState; type: WorkoutType;
  items: PlannedMove[]; virtualPt: boolean; movedFrom?: Id;
  reason?: 'user_moved' | 'shifted' | 'user_skipped' | 'day_passed' | 'no_slot' | 'pain';
  log?: WorkoutLog; createdAt: Instant;
  doneAt?: Instant;                      // when it ended: done, or stopped for pain after it had begun
  ownDay?: number;                       // made from this day of the person's own plan, counted from 0
}

export interface RepResult { index: number; angles: Record<string, number>; faults: FaultCode[] }
export interface SetResult {
  id: Id;                                // made on the phone, so sending twice is harmless
  workoutId: Id; exerciseId: string; variant?: PushUpVariant; source: SetSource;
  startedAt: Instant; endedAt: Instant;
  reps?: number; holdSeconds?: number; weightKg?: number;
  perRep: RepResult[]; faultyReps: Partial<Record<FaultCode, number>>;
  focusFault?: FaultCode; rulesVersion?: string;
  quality?: { readingsPerSecond: number; pausedMs: number };
}

export interface Mistake {
  id: Id; exerciseId: string; fault: FaultCode; state: MistakeState;
  firstSeenAt: Instant; lastSeenAt: Instant; timesRaised: number;
  baselineRate: number; latestRate: number;            // faulty reps divided by counted reps
  openedInWorkoutId: Id; latestWorkoutId: Id;
}

export interface CallOutcome {
  decision?: 'confirmed' | 'later_today' | 'tomorrow' | 'skipped';
  felt?: Felt; pain?: { area: BodyArea; urgent: boolean }; note?: string;
  source: 'tool' | 'hook' | 'pulled' | 'client_transcript' | 'taps';
}
export interface CallEvent {
  at: Instant; action: 'link' | 'update_workout' | 'report_pain' | 'save_and_advise' | 'call_ended';
  key: string; response: Record<string, unknown>;
  /** How an update left the workout. Its reply may be given again only while this is still so. */
  left?: string;
}
/** One idea about food or stretching: its short name, and one checked English sentence. */
export interface Tip { name: string; say: string }
/** `loads` is what the writer said it moves. Our own look at the words comes on top. */
export interface Stretch extends Tip { loads: BodyArea[] }
/** The checked ideas for a call. `madeFrom` is as below, and `at` is when they were written. */
export interface CoachTips { madeFrom: string; at: Instant; food: Tip[]; stretches: Stretch[] }
/** A checked sentence. `madeFrom` tells whether its facts are still the same when the call is answered. Empty: none. */
export interface CoachLine { madeFrom: string; own: string; english: string; tips?: CoachTips }
export interface Call {
  id: Id; workoutId: Id; kind: CallKind; dueAt: Instant; state: CallState;
  attempt: 1 | 2; origin: 'plan' | 'manual' | 'retry' | 'later';
  engine?: EngineKind; ringingAt?: Instant; answeredAt?: Instant; connectedAt?: Instant; endedAt?: Instant;
  endedBy?: 'user' | 'coach' | 'network' | 'timeout' | 'error'; endReason?: string;
  tokenHash?: string; tokenExpiresAt?: Instant; interactionId?: string;
  outcome?: CallOutcome; events: CallEvent[]; replacedBy?: Id;
  mistakeId?: Id;                        // the form point it brought up, set on answer
  coachLine?: CoachLine;                 // about the last workout, and ideas. Written while the phone rings
}

export interface UserDoc {
  schema: 1; version: number; userId: Id;
  kind: 'sample' | 'fresh' | 'real'; persona?: PersonaId; createdAt: Instant;
  profile: Profile | null;               // null until onboarding is finished
  consents: Consents;
  ownPlan?: OwnPlan;                     // instead of Maaya's plan, 02d section 9
  restUntil?: Instant;                   // after an urgent pain report, section 7.10
  workouts: Workout[]; sets: SetResult[]; mistakes: Mistake[]; calls: Call[]; devices: Device[];
}
