import { z } from "zod";
import { type OpenLog as OpenLogType, type Proposal, TALK_TURNS, TALK_WORDS } from "@/domain/talk";
import type { BodyArea, Id as IdType } from "@/domain/types";
import type { LogDraft } from "@/domain/voice-note";
import { ExerciseId, FeltAnswer, Id } from "./basics";
import type { Line } from "./calls";
import { holdSeconds, MOST_MOVES, MOST_SETS, reps, weightKg } from "./workouts";

export { TALK_KEPT, TALK_TURNS, TALK_WORDS } from "@/domain/talk";
export type { Proposal } from "@/domain/talk";

export const OpenLog: z.ZodType<OpenLogType> = z.strictObject({
  workoutId: Id, felt: FeltAnswer.nullable(),
  entries: z.array(z.strictObject({
    exerciseId: ExerciseId,
    sets: z.array(z.strictObject({ reps: reps.optional(), holdSeconds: holdSeconds.optional(), weightKg: weightKg.optional() })).max(MOST_SETS),
  })).max(MOST_MOVES),
});
export type OpenLog = OpenLogType;

export const TalkRequest = z.strictObject({
  words: z.string().trim().min(1).max(TALK_WORDS),
  history: z.array(z.strictObject({ who: z.enum(["you", "maaya"]), text: z.string().max(400) })).max(TALK_TURNS),
  /** What the talk is about: yesterday's open workout, else null for today. */
  workoutId: Id.nullable(),
  log: OpenLog.nullable(),
  /** The person has just answered "No" to the question about pain for these words. */
  painAsked: z.boolean(),
});
export type TalkRequest = z.infer<typeof TalkRequest>;

export interface TalkReply {
  /** The bubble. */
  say: string;
  /** To hear it. Null when there is no voice for the language. */
  line: Line | null;
  /** Open the pain questions. `say` is then a fixed text, and `propose` is null. */
  askPain: BodyArea | "somewhere" | null;
  propose: Proposal | null;
  /** The language model gave no usable answer. `say` is a fixed sentence. */
  isDown?: true;
}
export interface TalkHeard { words: string; draft: LogDraft | null; workoutId: IdType | null }
