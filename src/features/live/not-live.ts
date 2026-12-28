import type { CallTicket } from "@/contracts/calls";

// Why a call is not live, in one sentence. It always says that this call does not listen, so that nobody talks to it.

type Reason = NonNullable<CallTicket["fallbackReason"]>;
interface Words { daily: string; app_day: string; build: string; live: string; other: string; mic: string; deaf: string; again: string }

/** In English, like every screen and like the call that comes in its place. */
const WORDS: Words = {
  daily: "Your live minutes for today are used up", app_day: "Everybody's live minutes for today are used up",
  build: "The live minutes of this app are used up", live: "Too many live calls are on right now",
  other: "The live coach is not available right now", mic: "No microphone, so tap your answers.",
  deaf: ", so this is the short call: it cannot hear you, so tap your answers.", again: "Try the live call again",
};

const isLimit = (reason: Reason): reason is "daily" | "app_day" | "build" | "live" => ["daily", "app_day", "build", "live"].includes(reason);

/** `again` is null when another try could only end here again: the minutes are used up, or live calls are not set up. */
export function sayNotLive(reason: Reason | undefined): { text: string; again: string | null } {
  const canTry = reason !== undefined && !["daily", "app_day", "build"].includes(reason);
  const text = reason === "mic" ? WORDS.mic : WORDS[reason && isLimit(reason) ? reason : "other"] + WORDS.deaf;
  return { text, again: canTry ? WORDS.again : null };
}
