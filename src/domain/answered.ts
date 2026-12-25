import { isResting } from './calls';
import type { Ctx } from './ctx';
import { DomainError } from './errors';
import { raisedMistake } from './facts';
import { LIMITS } from './limits';
import { applyDecision, type DecisionResult } from './schedule';
import { applyNextTargets } from './targets';
import { addMinutes, addSeconds } from './time';
import { assertCallTransition } from './transitions';
import type { Call, CallOutcome, EngineKind, Id, UserDoc } from './types';

// What happens to a call from the moment it rings: put off, answered, connected, finished.

const REPEAT_SECONDS = 30;

function find(doc: UserDoc, callId: Id): Call {
  const call = doc.calls.find((item) => item.id === callId);
  if (!call) throw new DomainError('NOT_FOUND');
  return call;
}

const replace = (doc: UserDoc, call: Call): UserDoc =>
  ({ ...doc, calls: doc.calls.map((item) => (item.id === call.id ? call : item)) });

/** "Later" and "Tomorrow" on the ringing screen. */
export function putOff(
  doc: UserDoc, ctx: Ctx, { callId, choice }: { callId: Id; choice: 'later' | 'tomorrow' },
): { doc: UserDoc; result: { moved: DecisionResult | null; laterAt: string | null } } {
  const call = find(doc, callId);
  if (call.state !== 'ringing') throw new DomainError('CALL_CLOSED', { from: call.state, to: 'moved' });
  if (choice === 'tomorrow') {
    if (call.kind === 'post_workout') throw new DomainError('INVALID_INPUT', { fields: ['choice'] });
    const { doc: next, result } = applyDecision(replace(doc, { ...call, state: 'moved' }), ctx, {
      workoutId: call.workoutId, decision: { action: 'move', to: { day: 'tomorrow' } },
    });
    return { doc: next, result: { moved: result, laterAt: null } };
  }
  // During rest no rule makes a call by itself.
  if (isResting(doc, ctx.now)) return { doc: replace(doc, { ...call, state: 'moved' }), result: { moved: null, laterAt: null } };
  const later: Call = {
    id: ctx.newId(), workoutId: call.workoutId, kind: call.kind, state: 'scheduled', attempt: 1, origin: 'later',
    dueAt: addMinutes(ctx.now, LIMITS.laterMinutes), events: [],
  };
  const next = replace(doc, { ...call, state: 'moved', replacedBy: later.id });
  return { doc: { ...next, calls: [...next.calls, later] }, result: { moved: null, laterAt: later.dueAt } };
}

/**
 * Turns a ringing call into a running one. The same answer sent twice, or a step down from an engine that did not
 * start, gets the running call again. Everything else is CALL_CLOSED.
 */
export function answerCall(
  doc: UserDoc, ctx: Ctx, { callId, engine, fallbackFrom }: { callId: Id; engine: EngineKind; fallbackFrom?: EngineKind },
): { doc: UserDoc; result: Call } {
  const call = find(doc, callId);
  if (call.state === 'in_call' && !call.connectedAt) {
    const isRepeat = !!call.answeredAt && addSeconds(call.answeredAt, REPEAT_SECONDS) > ctx.now;
    if (!fallbackFrom && !isRepeat) throw new DomainError('CALL_CLOSED', { from: call.state, to: 'in_call' });
    if (call.engine === engine) return { doc, result: call };
    const result: Call = { ...call, engine };
    return { doc: replace(doc, result), result };
  }
  assertCallTransition(call, 'in_call');
  const workout = doc.workouts.find((item) => item.id === call.workoutId);
  // Remembered now, because the call itself can change the workout it was about.
  const mistake = workout && raisedMistake(doc, workout);
  const result: Call = { ...call, state: 'in_call', answeredAt: ctx.now, engine, ...(mistake && { mistakeId: mistake.id }) };
  return { doc: replace(doc, result), result };
}

export function connectCall(doc: UserDoc, ctx: Ctx, { callId, interactionId }: { callId: Id; interactionId?: string }): UserDoc {
  const call = find(doc, callId);
  if (call.state !== 'in_call') throw new DomainError('CALL_CLOSED', { from: call.state });
  if (call.connectedAt) return doc;
  return replace(doc, { ...call, connectedAt: ctx.now, ...(interactionId && { interactionId }) });
}

/** Ends a call once. A repeat, or a call that was closed in another way, stays as it is. */
export function finishCall(
  doc: UserDoc, ctx: Ctx, { callId, by, outcome }: { callId: Id; by: NonNullable<Call['endedBy']>; outcome?: CallOutcome },
): { doc: UserDoc; result: Call } {
  const call = find(doc, callId);
  if (call.state === 'completed' || call.state === 'failed') {
    // The clock or another window ended it before the person's own page could tell us. Its answers still count, once.
    if (!outcome || call.outcome) return { doc, result: call };
    const result: Call = { ...call, outcome };
    return { doc: withFelt(replace(doc, result), call, outcome), result };
  }
  if (call.state !== 'in_call' && call.state !== 'ringing' && call.state !== 'scheduled') return { doc, result: call };
  if (call.state !== 'in_call') throw new DomainError('CALL_CLOSED', { from: call.state, to: 'completed' });

  const state = by === 'network' || by === 'error' ? 'failed' : 'completed';
  assertCallTransition(call, state);
  const result: Call = { ...call, state, endedBy: by, endedAt: ctx.now, ...(outcome && { outcome }) };
  let next = replace(doc, result);
  if (state === 'completed' && call.mistakeId) {
    next = { ...next, mistakes: next.mistakes.map((mistake) =>
      mistake.id === call.mistakeId ? { ...mistake, timesRaised: mistake.timesRaised + 1 } : mistake) };
  }
  // An answer the person gave counts even when the line dropped after it.
  return { doc: withFelt(next, call, outcome), result };
}

const withFelt = (doc: UserDoc, call: Call, outcome: CallOutcome | undefined): UserDoc =>
  call.kind === 'post_workout' && call.engine === 'scripted' && outcome?.felt ? saveFelt(doc, call.workoutId, outcome.felt) : doc;

function saveFelt(doc: UserDoc, workoutId: Id, felt: NonNullable<CallOutcome['felt']>): UserDoc {
  const workout = doc.workouts.find((item) => item.id === workoutId);
  if (!workout?.log) return doc;
  const updated = { ...workout, log: { ...workout.log, felt } };
  return applyNextTargets({ ...doc, workouts: doc.workouts.map((item) => (item === workout ? updated : item)) }, workoutId);
}
