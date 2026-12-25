import type { Ctx } from '@/domain/ctx';
import type { BodyArea, Injury, Profile, UserDoc } from '@/domain/types';

export const NOW = '2026-12-26T02:35:00.000Z';   // Saturday, 8:05 AM in India

export function ctxAt(now = NOW): Ctx {
  let count = 0;
  return { now, newId: () => `${now}-${++count}` };
}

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
