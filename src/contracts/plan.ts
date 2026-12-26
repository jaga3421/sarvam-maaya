import { z } from "zod";
import { MOST, PLAN } from "@/domain/documents";
import { EXERCISES } from "@/domain/library/exercises";
import type { OwnMove, PlanDay } from "@/domain/types";
import { ExerciseId, hasNoRepeats, hasOneDecimal } from "./basics";
import type { HomeView } from "./calls";

const whole = ([least, most]: readonly [number, number]) => z.int().min(least).max(most);
const measureOf = (id: string) => EXERCISES.find((move) => move.id === id)?.measure;

const Move: z.ZodType<OwnMove> = z.strictObject({
  exerciseId: ExerciseId, sets: whole(PLAN.sets), reps: whole(PLAN.reps).optional(), holdSeconds: whole(PLAN.seconds).optional(),
  weightKg: z.number().min(PLAN.weightKg[0]).max(PLAN.weightKg[1]).refine(hasOneDecimal).optional(),
})
  // Exactly the amount that this move is counted in.
  .refine(({ exerciseId, reps, holdSeconds }) =>
    (measureOf(exerciseId) === "hold") === (holdSeconds !== undefined) && (holdSeconds === undefined) !== (reps === undefined), { path: ["reps"] });

// A log and the next target go by the move, so one day cannot have it twice.
const Day: z.ZodType<PlanDay> = z.strictObject({
  items: z.array(Move).min(1).max(MOST.moves).refine((items) => hasNoRepeats(items.map(({ exerciseId }) => exerciseId))),
});

/** What PUT /api/v1/plan takes. Small enough for every document: at most 56 moves, and no words from the page. */
export const PlanRequest = z.strictObject({ days: z.array(Day).min(1).max(MOST.days) });
export type PlanRequest = z.infer<typeof PlanRequest>;
export interface PlanSaved { home: HomeView }
