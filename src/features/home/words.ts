import type { HomeView } from "@/contracts/calls";
import type { DayMark } from "@/domain/progress";
import type { Decision, DecisionResult } from "@/domain/schedule";
import type { Instant, LocalDate } from "@/domain/types";

// Plain functions that turn what the server sent into words for the page.

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "today at 7:00 PM" → "Today", "7:00", "PM". */
export function splitWhen(when: string): { day: string; clock: string; half: string } {
  const [day = "", time = ""] = when.split(" at ");
  const [clock = "", half = ""] = time.split(" ");
  return { day: capitalise(day), clock, half };
}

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
/** "Mon 28 Dec". */
export const shortDay = (date: LocalDate): string => say(date, { weekday: "short", day: "numeric", month: "short" }).replace(",", "");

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

/** What to say about today when the next workout is on another day. */
export function aboutToday({ next, week, serverNow, timeZone, restUntil, shortCall }: HomeView): string | null {
  const today = dayOf(serverNow, timeZone);
  if (next && restUntil) return `You are resting until ${restUntil}.`;
  if (!next || next.date === today) return null;
  // Home shows that day by itself.
  if (shortCall) return null;
  const mark = week.days.find((day) => day.date === today)?.mark;
  if (mark === "done") return "Today’s workout is done. Nice work.";
  if (mark === "stopped") return "You stopped early today, and that was the right thing to do.";
  if (mark === "skipped") return "No workout today. Here is your next one.";
  return mark === "rest" ? "Today is a rest day." : null;
}

/** Why there is no workout at all. */
export const aboutNothing = ({ restUntil, hasInjury }: HomeView): string =>
  restUntil ? `You are resting until ${restUntil}.` : hasInjury ? "Rest until your injury is cleared." : "Nothing planned for the next days.";

export const MARK_NAMES: Record<DayMark, string> = {
  done: "done", stopped: "stopped early", skipped: "skipped", planned: "planned", rest: "rest day", none: "nothing planned",
};

/** The answer to a changed time, with the workout that had to make room. */
export function sayMoved({ startAt, when, shifted, dropped }: DecisionResult, timeZone: string): string {
  const moved = `Your workout is now ${when}.`;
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
