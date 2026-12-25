import { z } from "zod";

export const InviteRequest = z.strictObject({ code: z.string().trim().min(1).max(100) });
export type InviteRequest = z.infer<typeof InviteRequest>;
