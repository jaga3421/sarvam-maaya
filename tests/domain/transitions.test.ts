import { describe, expect, it } from 'vitest';
import { DomainError, type ErrorCode } from '@/domain/errors';
import { assertCallTransition, assertMistakeTransition, assertWorkoutTransition } from '@/domain/transitions';
import type { CallKind, CallState, MistakeState, WorkoutState } from '@/domain/types';

// Written out from the spec, not read from the tables in the code.
const CALL_STATES: CallState[] = ['scheduled', 'ringing', 'in_call', 'completed', 'moved', 'missed', 'cancelled', 'failed'];
const CALL_ALLOWED = [
  'scheduled>ringing', 'scheduled>moved', 'scheduled>cancelled', 'scheduled>missed',
  'ringing>in_call', 'ringing>moved', 'ringing>missed', 'ringing>cancelled',
  'in_call>completed', 'in_call>failed',
];
const WORKOUT_STATES: WorkoutState[] = ['planned', 'confirmed', 'in_progress', 'done', 'moved', 'skipped'];
const WORKOUT_ALLOWED = [
  'planned>confirmed', 'planned>in_progress', 'planned>moved', 'planned>skipped', 'planned>done',
  'confirmed>confirmed', 'confirmed>in_progress', 'confirmed>moved', 'confirmed>skipped', 'confirmed>done',
  'in_progress>done', 'in_progress>skipped',
];
const MISTAKE_STATES: MistakeState[] = ['open', 'improving', 'fixed'];
const MISTAKE_ALLOWED = [
  'none>open', 'fixed>open',
  'open>improving', 'open>open', 'open>fixed',
  'improving>improving', 'improving>open', 'improving>fixed',
];

function check(allowed: boolean, code: ErrorCode, run: () => void) {
  if (allowed) return expect(run).not.toThrow();
  let thrown: unknown;
  try { run(); } catch (error) { thrown = error; }
  expect(thrown).toBeInstanceOf(DomainError);
  expect((thrown as DomainError).code).toBe(code);
}

describe.each<CallKind>(['pre_workout', 'reminder', 'post_workout'])('%s call', (kind) => {
  const allowed = kind === 'reminder' ? [...CALL_ALLOWED, 'ringing>completed'] : CALL_ALLOWED;
  it.each(CALL_STATES.flatMap((from) => CALL_STATES.map((to) => [from, to] as const)))('%s to %s', (state, to) => {
    check(allowed.includes(`${state}>${to}`), 'CALL_CLOSED', () => assertCallTransition({ state, kind }, to));
  });
});

describe('workout', () => {
  it.each(WORKOUT_STATES.flatMap((from) => WORKOUT_STATES.map((to) => [from, to] as const)))('%s to %s', (from, to) => {
    check(WORKOUT_ALLOWED.includes(`${from}>${to}`), 'WORKOUT_CLOSED', () => assertWorkoutTransition(from, to));
  });
});

describe('mistake', () => {
  const froms = ['none', ...MISTAKE_STATES] as const;
  it.each(froms.flatMap((from) => MISTAKE_STATES.map((to) => [from, to] as const)))('%s to %s', (from, to) => {
    check(MISTAKE_ALLOWED.includes(`${from}>${to}`), 'INTERNAL', () => assertMistakeTransition(from, to));
  });
});
