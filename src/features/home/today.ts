import type { HomeView } from "@/contracts/calls";
import { LEFT_OUT, sayPartly, TYPE_NAMES } from "./kind-words";
import { aboutNothing, dayOf, untilStart } from "./words";

/** What the first card shows. Of all that is true, the first in this order. */
export type TodayState =
  | "ringing" | "resting"
  /** Today's workout can still be done. */
  | "ahead" | "started"
  | "done"
  /** It ended because something hurt. */
  | "early"
  /** Skipped, or nothing was planned for today, and there is a next workout. */
  | "free" | "rest"
  | "nothing";

export function stateOf({ activeCall, restUntil, next, plan, serverNow, timeZone }: HomeView): TodayState {
  if (activeCall?.state === "ringing") return "ringing";
  if (restUntil) return "resting";
  if (next && next.date <= dayOf(serverNow, timeZone)) return next.state === "in_progress" ? "started" : "ahead";
  const { mark } = plan.today;
  if (mark === "done") return "done";
  if (mark === "stopped") return "early";
  if (!next) return "nothing";
  return mark === "rest" ? "rest" : "free";
}

/** The large words, and the lines under them. */
export function todayWords(home: HomeView): { title: string; lines: string[] } {
  const { next, restUntil, serverNow, callTimes: { before, after } } = home;
  const state = stateOf(home);
  const missed = home.missedCall && !home.activeCall ? `Maaya called you ${home.missedCall}.` : null;
  const later = next && next.date > dayOf(serverNow, home.timeZone) ? `Your next workout: ${next.when}.` : null;
  const words = (title: string, ...lines: (string | null)[]) => ({ title, lines: lines.filter((line) => line !== null) });
  switch (state) {
    case "ringing": return words("Maaya is calling");
    case "resting": return words("Time to rest", `You are resting until ${restUntil}.`);
    case "ahead": {
      const what = [next!.name ?? TYPE_NAMES[next!.type], next!.isOwn && "your own plan", untilStart(home)].filter(Boolean).join(" · ");
      return words(`Today’s workout: ${next!.when.split(" at ")[1]}`, home.callsConsent ? sayBefore(before) : null, what, missed);
    }
    case "started": return words("You are in your workout", next!.name ?? TYPE_NAMES[next!.type]);
    case "done": return words(home.plan.today.partly ? sayPartly(home.plan.today.partly) : "Done for today. Nice work.", home.plan.today.leftOut ? LEFT_OUT : null, missed, home.callsConsent ? sayAfter(after, serverNow) : null, later);
    case "early": return words("You stopped early today", "That was the right thing to do.", later);
    case "free": return words("No workout today", missed, later);
    case "rest": return words("Rest day", missed, later);
    case "nothing": return words("Nothing planned", aboutNothing(home));
  }
}

type Time = HomeView["callTimes"]["before"];

function sayBefore(call: Time): string | null {
  if (!call) return null;
  if (call.state === "planned") return `Call with Maaya: ${call.clock}`;
  // The time of a call that is over can still lie ahead, so nothing is said about it.
  return call.state === "done" ? `You talked at ${call.clock}.` : "No call is planned before it.";
}

function sayAfter(call: Time, now: string): string | null {
  if (call?.state !== "planned") return null;
  return call.at > now ? `Maaya calls you at ${call.clock}.` : "Maaya calls you soon.";
}
