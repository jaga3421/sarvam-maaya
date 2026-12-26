import type { Ctx } from '@/domain/ctx';
import { changeType, fillPlan } from '@/domain/plan';
import type { BodyArea, FaultCode, Injury, Profile, SetResult, UserDoc, Workout } from '@/domain/types';

export const NOW = '2026-12-26T02:35:00.000Z';   // Saturday, 8:05 AM in India

let count = 0;
export const ctxAt = (now = NOW): Ctx => ({ now, newId: () => `id-${++count}` });

export const injury = (area: BodyArea, cleared = false): Injury =>
  ({ id: `injury-${area}`, area, since: '2026-12-20', cleared, source: 'setup' });

export const weighing = (weightKg: number): Pick<Profile, 'measurements'> =>
  ({ measurements: [{ date: '2026-12-20', heightCm: 162, weightKg }] });

/** An invented beginner: strength, mat and dumbbells, 64 kg, rests on Sunday. */
export function profileOf(changes: Partial<Profile> = {}): Profile {
  return {
    displayName: 'Asha', timeZone: 'Asia/Kolkata', language: { code: 'en', mix: false }, experience: 'new',
    equipment: ['mat', 'dumbbells'], workoutTime: '19:00', callTime: '08:00', restDays: [7], weeklyGoal: 4,
    goals: ['strength'], injuries: [], food: 'veg', reminderMinutes: 30, adultConfirmed: true,
    ...weighing(64), ...changes,
  };
}

export function docOf(profile: Profile | null = profileOf(), changes: Partial<UserDoc> = {}): UserDoc {
  return {
    schema: 1, version: 1, userId: 'user-1', kind: 'sample', createdAt: NOW, profile,
    consents: { calls: { granted: true, at: NOW } },
    workouts: [], sets: [], mistakes: [], calls: [], devices: [], ...changes,
  };
}

/** A filled plan whose first workout, today's, has push-ups. The week alone would give yoga on this Saturday. */
export function planWithPushUps(): UserDoc {
  const doc = fillPlan(docOf(), ctxAt());
  return changeType(doc, { workoutId: doc.workouts[0].id, type: 'calisthenics' });
}

/** A push-up workout on a day, planned as 2x10 and 2x15 s of plank. */
export const workoutOn = (id: string, date: string, changes: Partial<Workout> = {}): Workout => ({
  id, date, startAt: `${date}T13:30:00.000Z`, state: 'planned', type: 'calisthenics', virtualPt: true, createdAt: NOW,
  items: [
    { exerciseId: 'push_up', variant: 'knee', sets: 2, reps: 10, eachSide: false },
    { exerciseId: 'plank', sets: 2, holdSeconds: 15, eachSide: false },
  ],
  ...changes,
});

/** A checked set of push-ups in which the first reps have the given faults. */
export function pushUps(workoutId: string, reps: number, faulty: Partial<Record<FaultCode, number>>, changes: Partial<SetResult> = {}): SetResult {
  const faults = Object.entries(faulty) as [FaultCode, number][];
  return {
    id: `set-${++count}`, workoutId, exerciseId: 'push_up', variant: 'knee', source: 'simulated', startedAt: NOW, endedAt: NOW, reps,
    perRep: Array.from({ length: reps }, (_, index) => ({
      index, angles: {}, faults: faults.filter(([, times]) => index < times).map(([fault]) => fault) })),
    faultyReps: {}, ...changes,
  };
}
