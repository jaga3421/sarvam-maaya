import { z } from "zod";

/** A typed note has at most 500 characters. What was said in 30 seconds can be a little longer. */
export const PainNote = z.strictObject({ note: z.string().trim().min(1).max(2_000) });
export type PainNote = z.infer<typeof PainNote>;
/** `ask`: the page should ask whether something hurt. False says nothing about the person. */
export interface PainNoteReply { ask: boolean }
