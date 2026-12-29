import { z } from "zod";
import type { PersonaId } from "@/domain/types";

export const SessionRequest = z.strictObject({
  persona: z.enum(["sample_beginner", "skipped_yesterday", "not_a_beginner", "fresh_start", "after_abs_day"]),
});
export type SessionRequest = z.infer<typeof SessionRequest>;
/** What Supabase gave the browser for an email address and a password. The password itself never comes here. */
export const AccountRequest = z.strictObject({ accessToken: z.string().min(1).max(8_000), refreshToken: z.string().min(1).max(1_000) });
export type AccountRequest = z.infer<typeof AccountRequest>;
/** What a browser needs to sign somebody in at Supabase. All of it may be public. */
export interface SignInWays { url: string; publishableKey: string; cookie: string }
export interface AccountView { ways: SignInWays; /** Null for a guest. */ email: string | null; isGuest: boolean }
/** With it a guest's browser gives the guest an address and a password at Supabase. */
export interface GuestToken { accessToken: string }
export interface GuestKept { isAccount: boolean }
export interface SessionStarted { next: "/app/onboarding" | "/app/home" }

/** The people to try the app with, on the sign-in page. */
export const PERSON_CARDS: { id: PersonaId; title: string; text: string }[] = [
  { id: "sample_beginner", title: "Asha, about to work out", text: "A workout later today, and a good streak. Maaya speaks Tamil and English with her." },
  { id: "skipped_yesterday", title: "Ravi, missed yesterday", text: "Missed a day. Today is a new one. Maaya speaks English with him." },
];
/** Starts the set-up without an account. */
export const SET_UP_YOURSELF: PersonaId = "fresh_start";
