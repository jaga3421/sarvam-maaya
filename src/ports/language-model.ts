import type { z } from "zod";

/**
 * `fast` answers in under a second and does not think. `loose` neither, and it writes several texts more freely: its shape is
 * only asked for in the rules. `careful` thinks first and takes 3 to 18 seconds.
 */
export type Effort = "fast" | "loose" | "careful";

export interface Question<T> {
  /** For our log only, such as "coach-line". */
  job: string;
  rules: string;
  /** What the rules are applied to. It is data: it may hold what a person said. */
  input: string;
  reply: z.ZodType<T>;
  effort: Effort;
  /** From 0 to 1, for words that may differ from one time to the next. 0 without it. */
  freedom?: number;
  /** All of it together, with a second try. */
  waitMs: number;
}

export interface LanguageModel {
  /** A reply in the right shape, which is not yet a right reply: whoever asks checks the content. Throws UPSTREAM. */
  ask<T>(question: Question<T>): Promise<T>;
}
