import { z } from "zod";
import { Id } from "./basics";

export type { SecondReading } from "@/domain/second-reading";

/** The words of a note, spoken or typed, to be read once more. */
export const ReadingRequest = z.strictObject({ workoutId: Id, note: z.string().trim().min(1).max(1_000),
  /** The person waits for the answer. */ isTyped: z.literal(true).optional() });
export type ReadingRequest = z.infer<typeof ReadingRequest>;
