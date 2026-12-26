import { answerCall, finishCall } from '@/domain/answered';
import { claimCall } from '@/domain/calls';
import type { Ctx } from '@/domain/ctx';
import { confirmLog } from '@/domain/log';
import { recordSet } from '@/domain/mistakes';
import { startWorkout } from '@/domain/plan';
import { reportPain } from '@/domain/safety';
import { addMinutes, toInstant } from '@/domain/time';
import type { CallEvent, SetResult, UserDoc, Workout } from '@/domain/types';
import { normalise } from '@/domain/upkeep';
import { docOf, profileOf } from './build';

// An invented person who uses the app every day.

export const TZ = 'Asia/Kolkata';
export const FIRST_DAY = '2026-12-26';

export const start = (): UserDoc => docOf(profileOf({ restDays: [7] }), { userId: '00000000-0000-4000-8000-00000000000a' });

/** One person's own row of IDs, so that two runs of the same life can be compared. */
export function idsOf(): (now: string) => Ctx {
  let count = 0;
  return (now) => ({ now, newId: () => `00000000-0000-4000-8000-${String(++count).padStart(12, '0')}` });
}

/** The whole of one day: a call in the morning, a workout with checked sets, its log, and the second call. */
export function live(doc: UserDoc, date: string, day: number, at: (now: string) => Ctx): UserDoc {
  const time = (clock: string) => toInstant(date, clock, TZ);
  let next = normalise(doc, at(time('08:00')), { retry: false });
  const workout = next.workouts.find((item) => item.date === date && item.state === 'planned');
  if (!workout) return next;
  next = talk(next, workout, 'pre_workout', time('08:00'), at);
  if (day % 17 === 5) return next;                              // this one is missed
  next = startWorkout(next, at(time('19:00')), { workoutId: workout.id, virtualPt: true });
  for (const [move, item] of workout.items.entries()) for (let set = 0; set < item.sets; set++) {
    const sent: SetResult = {
      id: at(time('19:00')).newId(), workoutId: workout.id, exerciseId: item.exerciseId, ...(item.variant && { variant: item.variant }),
      source: 'camera', startedAt: addMinutes(time('19:00'), move * 5 + set), endedAt: addMinutes(time('19:01'), move * 5 + set),
      ...(item.reps ? { reps: item.reps } : { holdSeconds: item.holdSeconds }), faultyReps: {}, rulesVersion: 'rules-2026-12',
      quality: { readingsPerSecond: 24.5, pausedMs: 120 },
      perRep: Array.from({ length: item.reps ?? item.holdSeconds! }, (_, index) => ({
        index, angles: { elbow: 91.4 + index, hip: 171.25, shoulder: 44.5 },
        faults: item.exerciseId === 'push_up' && index < (day >> 3) % 5 ? ['pushup.shallow' as const] : [],
      })),
    };
    next = recordSet(next, at(sent.endedAt), sent);
  }
  const entries = workout.items.map(({ exerciseId, variant, sets, reps, holdSeconds }) => ({
    exerciseId, ...(variant && { variant }), sets: Array.from({ length: sets }, () => (reps ? { reps } : { holdSeconds })) }));
  next = confirmLog(next, at(time('19:40')), {
    workoutId: workout.id, log: { entries, source: 'typed', note: 'Felt strong today, slept well.', felt: (['easy', 'right', 'hard'] as const)[day % 3] } }).doc;
  next = talk(next, workout, 'post_workout', time('19:41'), at);
  if (day % 90 === 40) next = reportPain(next, at(time('21:00')), { area: (['wrist', 'knee', 'neck'] as const)[day % 3]!, urgent: false, source: 'log' }).doc;
  // It gets better after three weeks.
  if (day % 90 === 61) next = { ...next, profile: { ...next.profile!, injuries: next.profile!.injuries.map((injury) => ({ ...injury, cleared: true })) } };
  return next;
}

function talk(doc: UserDoc, workout: Workout, kind: 'pre_workout' | 'post_workout', now: string, at: (now: string) => Ctx): UserDoc {
  const call = doc.calls.find((item) => item.workoutId === workout.id && item.kind === kind && item.state === 'scheduled');
  if (!call) return doc;
  let next = claimCall(doc, at(addMinutes(now, 1)), call.id).doc;
  next = answerCall(next, at(addMinutes(now, 1)), { callId: call.id, engine: 'voice_agent', tokenHash: 'a'.repeat(64) }).doc;
  const events: CallEvent[] = [{ at: now, action: 'link', key: 'a'.repeat(64), response: {} },
    { at: now, action: 'update_workout', key: 'confirm|||', response: { ok: true, say: 'Done. Your workout is today at 7:00 PM.', start: workout.startAt } }];
  next = { ...next, calls: next.calls.map((item) => (item.id === call.id ? { ...item, interactionId: 'interaction-0123456789', events } : item)) };
  return finishCall(next, at(addMinutes(now, 3)), { callId: call.id, by: 'coach' }).doc;
}
