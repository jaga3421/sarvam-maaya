import { z } from "zod";
import type { PersonaId } from "@/domain/types";

export const SessionRequest = z.strictObject({
  persona: z.enum(["sample_beginner", "skipped_yesterday", "not_a_beginner", "fresh_start"]),
});
export type SessionRequest = z.infer<typeof SessionRequest>;
export interface SessionStarted { next: "/app/onboarding" | "/app/home" }

/** The cards on the sign-in page. */
export const PERSON_CARDS: { id: PersonaId; title: string; text: string }[] = [
  { id: "sample_beginner", title: "Asha, just started", text: "Did yesterday’s workout. Push-ups need work." },
  { id: "skipped_yesterday", title: "Asha, missed yesterday", text: "Skipped yesterday’s workout." },
  { id: "not_a_beginner", title: "Ravi, trains often", text: "Form check is off." },
  { id: "fresh_start", title: "Start fresh", text: "Set up your own plan." },
];
