import { z } from "zod";
import type { PersonaId } from "@/domain/types";

export const SessionRequest = z.strictObject({
  persona: z.enum(["sample_beginner", "skipped_yesterday", "not_a_beginner", "fresh_start", "after_abs_day"]),
});
export type SessionRequest = z.infer<typeof SessionRequest>;
export interface SessionStarted { next: "/app/onboarding" | "/app/home" }

/** The cards on the sign-in page. */
export const PERSON_CARDS: { id: PersonaId; title: string; text: string }[] = [
  { id: "sample_beginner", title: "Asha, just started", text: "Did yesterday’s workout. Push-ups need work." },
  { id: "skipped_yesterday", title: "Asha, missed yesterday", text: "Skipped yesterday’s workout." },
  { id: "not_a_beginner", title: "Ravi, trains often", text: "Form check is off." },
  { id: "after_abs_day", title: "Demo: after abs day", text: "Meera has just trained. The coach rings to ask about it." },
  { id: "fresh_start", title: "Start fresh", text: "Set up your own plan." },
];
