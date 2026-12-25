import { DomainError } from './errors';
import { localDate } from './time';
import type { Call, CallState, Instant, MistakeState, UserDoc, Workout, WorkoutState } from './types';

export const CALL_TRANSITIONS: Record<CallState, readonly CallState[]> = {
  scheduled: ['ringing', 'moved', 'cancelled', 'missed'],
  ringing: ['in_call', 'moved', 'missed', 'cancelled', 'completed'],   // completed: reminders only
  in_call: ['completed', 'failed'],
  completed: [],
  moved: [],
  missed: [],
  cancelled: [],
  failed: [],
};

export const WORKOUT_TRANSITIONS: Record<WorkoutState, readonly WorkoutState[]> = {
  planned: ['confirmed', 'in_progress', 'moved', 'skipped', 'done'],
  confirmed: ['confirmed', 'in_progress', 'moved', 'skipped', 'done'],
  in_progress: ['done', 'skipped'],
  done: [],
  moved: [],
  skipped: [],
};

export const MISTAKE_TRANSITIONS: Record<MistakeState | 'none', readonly MistakeState[]> = {
  none: ['open'],
  open: ['improving', 'open', 'fixed'],
  improving: ['improving', 'open', 'fixed'],
  fixed: ['open'],
};

/** Throws CALL_CLOSED unless this call may go to that state. */
export function assertCallTransition(call: Pick<Call, 'state' | 'kind'>, to: CallState): void {
  const allowed = CALL_TRANSITIONS[call.state].includes(to)
    && !(call.state === 'ringing' && to === 'completed' && call.kind !== 'reminder');
  if (!allowed) throw new DomainError('CALL_CLOSED', { from: call.state, to });
}

/** Throws WORKOUT_CLOSED unless a workout may go from one state to the other. */
export function assertWorkoutTransition(from: WorkoutState, to: WorkoutState): void {
  if (!WORKOUT_TRANSITIONS[from].includes(to)) throw new DomainError('WORKOUT_CLOSED', { from, to });
}

/** Throws INVALID_INPUT for a workout of a later day. It cannot be started, given a set or logged yet. */
export function assertDayHasCome({ profile }: UserDoc, workout: Workout, now: Instant): void {
  if (profile && workout.date > localDate(now, profile.timeZone)) throw new DomainError('INVALID_INPUT', { fields: ['date'] });
}

/** No user action can cause a wrong mistake transition, so it is a fault in our code: INTERNAL. */
export function assertMistakeTransition(from: MistakeState | 'none', to: MistakeState): void {
  if (!MISTAKE_TRANSITIONS[from].includes(to)) throw new DomainError('INTERNAL', { from, to });
}
