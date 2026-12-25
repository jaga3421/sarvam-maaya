import { z } from "zod";
import { EXERCISES } from "@/domain/library/exercises";
import type { BodyArea, Felt, WorkoutType } from "@/domain/types";

export const Id = z.uuid({ version: "v4" }).lowercase();
/** UTC with milliseconds, exactly as toISOString() writes it. */
export const Instant = z.iso.datetime({ precision: 3 });
export const LocalDate = z.iso.date();
export const LocalTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

export const ExerciseId = z.string().refine((id) => EXERCISES.some((move) => move.id === id));
export const Variant = z.enum(["wall", "knee", "full"]);
export const Type = z.enum(["calisthenics", "yoga", "resistance"] satisfies WorkoutType[]);
export const Area = z.enum([
  "neck", "shoulder", "elbow", "wrist", "back", "hip", "knee", "ankle", "other",
] satisfies BodyArea[]);
export const FeltAnswer = z.enum(["easy", "right", "hard"] satisfies Felt[]);

export const hasNoRepeats = (list: unknown[]): boolean => new Set(list).size === list.length;
/** At most one decimal. Compares as text, because 70.1 * 10 is not a whole number. */
export const hasOneDecimal = (value: number): boolean => /^\d+(?:\.\d)?$/.test(String(value));
