import { randomUUID } from "node:crypto";
import type { Actor } from "@/ports/store";
import type { Id, UserDoc } from "@/domain/types";

export const AT = "2026-12-26T01:30:00.000Z";

export const actorOf = (userId: Id): Actor => ({ kind: "user", userId });

/** An invented person with every optional field absent. */
export function sparseDoc(): UserDoc {
  return {
    schema: 1, version: 1, userId: randomUUID(), kind: "fresh", createdAt: AT, profile: null, consents: {},
    workouts: [], sets: [], mistakes: [], calls: [], devices: [],
  };
}

/** An invented person with every optional field present, and text outside English. */
export function fullDoc(): UserDoc {
  const [workoutId, callId, id] = [randomUUID(), randomUUID(), randomUUID()];
  return {
    schema: 1, version: 1, userId: randomUUID(), kind: "sample", persona: "sample_beginner", createdAt: AT,
    profile: {
      displayName: "மாயா Test 💪", timeZone: "Asia/Kolkata", language: { code: "ta", mix: true }, experience: "new",
      equipment: ["mat", "dumbbells"], loadKg: 2.5, workoutTime: "07:00", callTime: "06:30", restDays: [7], weeklyGoal: 3,
      goals: ["habit"], injuries: [{ id, area: "knee", since: "2026-12-01", cleared: true, source: "setup" }], food: "veg",
      reminderMinutes: 15, measurements: [{ date: "2026-12-20", heightCm: 170.5, weightKg: 70.1, waistCm: 80 }],
      adultConfirmed: true,
    },
    consents: { calls: { granted: true, at: AT }, camera: { granted: false, at: AT } },
    ownPlan: { since: "2026-12-25", standIns: { "a-workout": 1 }, days: [{ items: [{ exerciseId: "curl", sets: 3, reps: 12, weightKg: 7.5 }] }, { items: [{ exerciseId: "plank", sets: 2, holdSeconds: 45 }] }] },
    workouts: [{
      id: workoutId, date: "2026-12-26", startAt: AT, state: "done", type: "calisthenics", virtualPt: true, movedFrom: id,
      items: [{ exerciseId: "push_up", variant: "wall", sets: 2, reps: 8, eachSide: false, weightKg: 0.5 }],
      reason: "user_moved", createdAt: AT, doneAt: AT, ownDay: 1,
      log: {
        entries: [{ exerciseId: "push_up", variant: "wall", sets: [{ reps: 8, weightKg: 1 }, { holdSeconds: 20 }] }],
        note: 'line one\nline "two"', felt: "right", source: "voice", confirmedAt: AT,
      },
    }],
    sets: [{
      id, workoutId, exerciseId: "push_up", variant: "wall", source: "simulated", startedAt: AT, endedAt: "2026-12-26T01:31:00.007Z",
      reps: 1, holdSeconds: 5, weightKg: 1, perRep: [{ index: 0, angles: { elbow: 91.25 }, faults: ["pushup.shallow"] }],
      faultyReps: { "pushup.shallow": 1 }, focusFault: "pushup.shallow", rulesVersion: "1",
      quality: { readingsPerSecond: 14.5, pausedMs: 0 },
    }],
    mistakes: [{
      id, exerciseId: "push_up", fault: "pushup.shallow", state: "open", firstSeenAt: AT, lastSeenAt: AT, timesRaised: 0,
      baselineRate: 0.375, latestRate: 0.1, openedInWorkoutId: workoutId, latestWorkoutId: workoutId,
    }],
    calls: [{
      id: callId, workoutId, kind: "pre_workout", dueAt: AT, state: "completed", attempt: 1, origin: "manual", engine: "scripted",
      ringingAt: AT, answeredAt: AT, connectedAt: AT, endedAt: AT, endedBy: "coach", endReason: "done",
      tokenHash: randomUUID(), tokenExpiresAt: AT, interactionId: "test", replacedBy: id,
      outcome: { decision: "confirmed", felt: "easy", pain: { area: "knee", urgent: false }, note: "ok", source: "taps" },
      events: [{ at: AT, action: "update_workout", key: "k", response: { ok: true, nested: { list: [] } } }],
    }, {
      id, workoutId, kind: "post_workout", dueAt: AT, state: "scheduled", attempt: 2, origin: "retry", events: [],
    }],
    devices: [{
      // An address belongs to one phone, so two people never share one.
      id, endpoint: `https://push.test/${randomUUID()}`, keys: { p256dh: "test-p", auth: "test-a" }, platform: "android", createdAt: AT,
      lastOkAt: AT, failures: 0,
    }],
  };
}
