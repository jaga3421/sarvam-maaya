import { z } from "zod";

/** The word that the person types. It is the same in every language, and must match exactly. */
export const DELETE_WORD = "DELETE";

export const DeleteRequest = z.strictObject({ confirm: z.literal(DELETE_WORD) });
export type DeleteRequest = z.infer<typeof DeleteRequest>;
