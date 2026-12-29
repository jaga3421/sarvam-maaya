import { z } from "zod";
import { FAULT_ORDER, FAULTS } from "@/domain/library/faults";
import type { Decision, DecisionResult, Stop } from "@/domain/schedule";
import type { Id as IdType, Mistake, SetResult as SetResultType, Workout as WorkoutType, WorkoutLog } from "@/domain/types";
import { Area, ExerciseId, FeltAnswer, Id, Instant, LocalDate, LocalTime, Type, Variant } from "./basics";
import type { HomeView, WorkoutView } from "./calls";

// Whether a time is possible is for the rules to say, because they answer with a suggestion.
export const DecisionRequest: z.ZodType<Decision | Stop> = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("confirm") }),
  z.strictObject({ action: z.literal("skip") }),
  z.strictObject({ action: z.literal("stop"), restFrom: Instant.optional() }),
  z.strictObject({
    action: z.literal("move"),
    to: z.union([
      z.strictObject({ inMinutes: z.int() }),
      z.strictObject({ day: z.enum(["today", "tomorrow"]), time: LocalTime.optional() }),
    ]),
  }),
]);
export type DecisionSaved = DecisionResult & {
  home: HomeView;
  /** After a new time, for somebody who wants calls: when the call before it rings now, or null when none is planned. */
  callsAt?: string | null;
};

export const TypeRequest = z.strictObject({ type: Type });
export type TypeRequest = z.infer<typeof TypeRequest>;
export const StartRequest = z.strictObject({ virtualPt: z.boolean() });
export type StartRequest = z.infer<typeof StartRequest>;

const Fault = z.enum(FAULT_ORDER);
export const reps = z.int().min(0).max(200);
export const holdSeconds = z.number().min(0).max(1800);
export const weightKg = z.number().min(0).max(200);
/** The most that one log can hold. */
export const MOST_MOVES = 12;
export const MOST_SETS = 10;

const MAX_CHECKED = 200;
/** The most joints that one move is judged by, with room to spare. */
const MAX_ANGLES = 8;
/** A checked set has one item for each rep, or for each full second of a hold, as far as the list can go. */
const checkedItems = (set: { reps?: number; holdSeconds?: number }): number =>
  Math.min(MAX_CHECKED, set.reps ?? Math.floor(set.holdSeconds ?? 0));

/** The service also checks that the set ended within 24 hours of now. */
export const SetRequest: z.ZodType<SetResultType> = z.strictObject({
  id: Id, workoutId: Id, exerciseId: ExerciseId, variant: Variant.optional(),
  source: z.enum(["camera", "simulated", "voice", "typed"]),
  startedAt: Instant, endedAt: Instant,
  reps: reps.optional(), holdSeconds: holdSeconds.optional(), weightKg: weightKg.optional(),
  perRep: z.array(z.strictObject({
    index: z.int().min(0).max(200), angles: z.record(z.string().max(40), z.number()).refine((angles) => Object.keys(angles).length <= MAX_ANGLES),
    faults: z.array(Fault).max(FAULT_ORDER.length),
  })).max(MAX_CHECKED),
  faultyReps: z.partialRecord(Fault, z.int().min(0)),        // counted again by recordSet
  focusFault: Fault.optional(), rulesVersion: z.string().max(40).optional(),
  quality: z.strictObject({ readingsPerSecond: z.number().min(0), pausedMs: z.number().min(0) }).optional(),
})
  .refine((set) => set.endedAt > set.startedAt, { path: ["endedAt"] })
  .refine((set) => set.reps !== undefined || set.holdSeconds !== undefined, { path: ["reps"] })
  .refine((set) => !["camera", "simulated"].includes(set.source) || set.perRep.length === checkedItems(set), { path: ["perRep"] })
  .refine((set) => set.perRep.every((rep) => rep.faults.every((fault) => FAULTS[fault].exerciseId === set.exerciseId)), { path: ["perRep"] })
  .refine((set) => !set.focusFault || FAULTS[set.focusFault].exerciseId === set.exerciseId, { path: ["focusFault"] });
export interface SetSaved { mistake: Mistake | null; workout: WorkoutView }

const LoggedSet = z.strictObject({ reps: reps.optional(), holdSeconds: holdSeconds.optional(), weightKg: weightKg.optional() })
  .refine((set) => set.reps !== undefined || set.holdSeconds !== undefined);   // a blank row saves nothing

const logFields = {
  entries: z.array(z.strictObject({
    exerciseId: ExerciseId, variant: Variant.optional(), sets: z.array(LoggedSet).min(1).max(MOST_SETS),
  })).min(1).max(MOST_MOVES),
  note: z.string().trim().max(500).optional(),
  felt: FeltAnswer.optional(),
  source: z.enum(["typed", "voice", "sets"]),
};
export const LogRequest = z.strictObject(logFields);
export type LogRequest = z.infer<typeof LogRequest>;
/** What the person confirmed, as it is kept. */
export type KeptLog = Pick<WorkoutLog, "entries" | "felt" | "note">;
/** `log` is the first one that was confirmed. A later one changes nothing, so it can differ from what was just sent. */
export interface LogSaved { home: HomeView; postCallId: IdType | null; log: KeptLog }

export const PainRequest = z.strictObject({
  area: Area, urgent: z.boolean(), exerciseId: ExerciseId.optional(), source: z.enum(["setup", "call", "log", "set"]),
  /** When the person reported it. The server takes at most 48 hours ago, and never a later time than now. */
  at: Instant.optional(),
});
export type PainRequest = z.infer<typeof PainRequest>;
export interface PainSaved { text: string; urgent: boolean; home: HomeView }

const Log: z.ZodType<WorkoutLog> = z.strictObject({ ...logFields, confirmedAt: Instant });
const PlannedMove = z.strictObject({
  exerciseId: ExerciseId, variant: Variant.optional(), sets: z.int().min(1).max(6),
  reps: z.int().min(1).max(50).optional(), holdSeconds: z.int().min(5).max(300).optional(),
  eachSide: z.boolean(), weightKg: weightKg.optional(),
}).refine((move) => (move.reps === undefined) !== (move.holdSeconds === undefined));

/** A stored workout. */
export const Workout: z.ZodType<WorkoutType> = z.strictObject({
  id: Id, date: LocalDate, startAt: Instant, type: Type, items: z.array(PlannedMove), virtualPt: z.boolean(),
  state: z.enum(["planned", "confirmed", "in_progress", "done", "moved", "skipped"]), movedFrom: Id.optional(),
  reason: z.enum(["user_moved", "shifted", "user_skipped", "day_passed", "no_slot", "pain"]).optional(),
  log: Log.optional(), createdAt: Instant, doneAt: Instant.optional(), ownDay: z.int().min(0).max(6).optional(),
});
