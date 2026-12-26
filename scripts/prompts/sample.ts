import type { Ctx } from "@/domain/ctx";
import { confirmLog } from "@/domain/log";
import type { Call, CallKind, PersonaId, UserDoc, Workout } from "@/domain/types";
import { buildPersona } from "@/dummy/personas";
import type { UserStore } from "@/ports/store";
import type { Deps } from "@/services/deps";

// The invented people whose prompts are shown. Always at the same moment, so that the page changes only when a prompt does.

const NOW = "2027-01-06T14:00:00.000Z"; // Wednesday, 7:30 PM in India

export interface Sample { ctx: Ctx; doc: UserDoc; call: Call; workout: Workout }

/** Asha speaks Tamil mixed with English, and has just finished her workout before the call after it. */
export function sample(kind: Exclude<CallKind, "reminder">, persona: PersonaId = "sample_beginner"): Sample {
  let count = 0;
  const ctx: Ctx = { now: NOW, newId: () => `sample-${++count}` };
  let doc = buildPersona(persona, ctx);
  const isDone = persona === "after_abs_day";
  const today = doc.workouts.filter(({ state }) => state === (isDone ? "done" : "planned")).toSorted((a, b) => a.startAt.localeCompare(b.startAt)).at(isDone ? -1 : 0)!;
  if (kind === "post_workout" && !isDone) {
    const entries = today.items.map(({ exerciseId, variant, sets, reps, holdSeconds }) => ({
      exerciseId, ...(variant && { variant }), sets: Array.from({ length: sets }, () => (reps === undefined ? { holdSeconds: holdSeconds! } : { reps })),
    }));
    doc = confirmLog(doc, ctx, { workoutId: today.id, log: { entries, source: "typed" } }).doc;
  }
  const call: Call = {
    id: "sample-call", workoutId: today.id, kind, dueAt: NOW, state: "completed", attempt: 1, origin: "plan", engine: "voice_agent",
    answeredAt: NOW, connectedAt: NOW, endedAt: NOW, endedBy: "user", events: [],
  };
  doc = { ...doc, consents: { ...doc.consents, documents: { granted: true, at: NOW } }, calls: [...doc.calls, call] };
  return { ctx, doc, call, workout: doc.workouts.find(({ id }) => id === today.id)! };
}

/** What a service needs around one person. It reads that person and saves nothing. */
export const depsFor = ({ ctx, doc }: Sample) => ({
  store: { read: async () => doc, update: async (_, rule) => rule(doc).result } as Partial<UserStore> as UserStore,
  clock: () => ctx.now, ids: ctx.newId, people: buildPersona, push: { send: async () => 500 } as Deps["push"], appOrigin: "https://app.example",
  rate: { hit: async () => 1, undo: async () => {}, count: async () => 0 }, countForAddress: async () => {},
});
