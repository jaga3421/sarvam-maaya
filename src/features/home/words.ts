import type { HomeView } from "@/contracts/calls";
import type { DecisionSaved } from "@/contracts/workouts";
import type { Decision } from "@/domain/schedule";
import type { Instant, LocalDate } from "@/domain/types";

// Plain functions that turn what the server sent into words for the page.

/** The calendar day in the person's zone. sv-SE writes dates as 2026-12-26. */
export const dayOf = (at: Instant, timeZone: string): LocalDate => new Intl.DateTimeFormat("sv-SE", { timeZone }).format(new Date(at));

/** HH:MM in the person's zone, for a time field. */
export const timeOf = (at: Instant, timeZone: string): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at));

const say = (date: LocalDate, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

export const weekdayOf = (date: LocalDate): string => say(date, { weekday: "long" });
/** "12 December 2026". */
export const sayDate = (date: LocalDate): string => say(date, { day: "numeric", month: "long", year: "numeric" });
/** For the tile with the date: "28" and "DEC". */
export const dayParts = (date: LocalDate): { number: string; month: string } =>
  ({ number: say(date, { day: "numeric" }), month: say(date, { month: "short" }).toUpperCase() });

/** How long until today's workout, or null when it is not today. */
export function untilStart({ next, serverNow, timeZone }: HomeView): string | null {
  if (!next || next.date !== dayOf(serverNow, timeZone)) return null;
  if (next.state === "in_progress") return "Started";
  const minutes = Math.ceil((Date.parse(next.startAt) - Date.parse(serverNow)) / 60_000);
  if (minutes <= 0) return "Ready when you are";
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  const parts = [hours > 0 && `${hours} ${hours === 1 ? "hour" : "hours"}`, rest > 0 && `${rest} min`];
  return `In ${parts.filter(Boolean).join(" ")}`;
}

/** Why a light day is in the plan. */
export const EASY_DAY = "An easy day, so your muscles can rest.";

/** Why there is no workout at all. */
export const aboutNothing = ({ restUntil, hasInjury }: HomeView): string =>
  restUntil ? `You are resting until ${restUntil}.` : hasInjury ? "Rest until your injury is cleared." : "Nothing planned for the next days.";

/** The answer to a changed time, with the workout that had to make room. */
export function sayMoved({ startAt, when, shifted, dropped, callsAt }: Omit<DecisionSaved, "home">, timeZone: string): string {
  const call = callsAt === undefined ? "" : callsAt === null ? " No call is planned before it." : ` Maaya calls you ${callsAt}.`;
  const moved = `Your workout is now ${when}.${call}`;
  if (dropped) return `${moved} No other day was free for ${weekdayOf(dayOf(startAt, timeZone))}’s workout, so that one is skipped.`;
  if (!shifted) return moved;
  const [day] = shifted.when.split(" at ");
  return `${moved} ${weekdayOf(dayOf(startAt, timeZone))}’s workout moved to ${day}.`;
}

type Move = Extract<Decision, { action: "move" }>;

/** Reads the server's suggestion, such as "tomorrow at 7:00 AM", back into a decision. */
export function readSuggestion(suggestion: unknown): Move | null {
  const match = typeof suggestion === "string" && /^(today|tomorrow) at (\d{1,2}):(\d{2}) (AM|PM)$/.exec(suggestion);
  if (!match) return null;
  const [, day, hour, minute, half] = match;
  const hours = (Number(hour) % 12) + (half === "PM" ? 12 : 0);
  return { action: "move", to: { day: day as "today" | "tomorrow", time: `${String(hours).padStart(2, "0")}:${minute}` } };
}
