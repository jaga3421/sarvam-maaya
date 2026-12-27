import { z } from "zod";
import type { MoveView } from "./calls";

export const StepsRequest = z.object({ exerciseId: z.string().min(1).max(64) });
export type StepsRequest = z.infer<typeof StepsRequest>;
/** Null when there is no translation that we can trust. The English steps stay on screen then. */
export interface StepsReply { own: MoveView["own"] | null }
