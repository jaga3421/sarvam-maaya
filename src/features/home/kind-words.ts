import type { DayPlan, DayTile, HomeView, Partly } from "@/contracts/calls";
import type { DayMark } from "@/domain/progress";
import type { Felt, LocalDate, WorkoutType } from "@/domain/types";
import { sayDate, weekdayOf } from "./words";

// What the cards with the streak and the plan say. Never a word of blame.

export const TYPE_NAMES: Record<WorkoutType, string> = { calisthenics: "Body strength", yoga: "Yoga", resistance: "Weights" };
/** Under a date, where there is room for one word. */
export const TYPE_WORDS: Record<WorkoutType, string> = { calisthenics: "Body", yoga: "Yoga", resistance: "Weights" };

export const REST_WELL = "Rest well. Your health comes first.";
/** After pain ended a workout that had begun. The same on every page. */
export const STOPPED_EARLY = "Stopped early";

/** After a workout that was finished without the move that hurt. */
export const LEFT_OUT = "Leaving out the move that hurt was the right thing to do.";

/** After a workout that was not done in full. */
export const sayPartly = ({ done, of }: Partly): string => `You did ${done} of ${of} moves. That counts.`;

/** The words beside the streak. Of the days only the latest three count, today with them. */
export function kindWords(current: number, days: readonly Pick<DayTile, "mark" | "isHurt">[]): string {
  const last = days.findLast(({ mark, isHurt }) => isHurt || mark === "done" || mark === "stopped" || mark === "skipped");
  if (last?.isHurt || last?.mark === "stopped") return REST_WELL;
  if (current >= 7) return "Wow. This is who you are now.";
  if (current >= 3) return "You are building a habit.";
  if (current >= 1) return "Good start. Keep going.";
  return days.slice(-3).some(({ mark }) => mark === "skipped") ? "Today is a new start." : "Your first day counts the most.";
}

/** Where "Log workout" leads, or null when there is nothing to log. */
export function logAddress({ plan, toConfirm, restUntil }: Pick<HomeView, "plan" | "toConfirm" | "restUntil">): string | null {
  const state = plan.today.workout?.state;
  if (!restUntil && (state === "planned" || state === "confirmed" || state === "in_progress")) return "/app/talk?log=today";
  return toConfirm ? LOG_YESTERDAY : null;
}
export const LOG_YESTERDAY = "/app/talk?log=yesterday";

const MARKS: Record<DayMark, string> = {
  done: "done", stopped: "stopped early", skipped: "missed", planned: "not logged yet", rest: "rest day", none: "no workout",
};

/** "Monday 27: done, Strength", for somebody who does not see the tile. */
export function tileLabel({ date, mark, type, name }: DayTile, today: LocalDate): string {
  const isToday = date === today;
  const words = [isToday && "today", isToday && mark === "planned" ? "planned" : isToday && mark === "skipped" ? "skipped" : MARKS[mark], name ?? (type && TYPE_NAMES[type])];
  return `${weekdayOf(date)} ${dayNumber(date)}: ${words.filter(Boolean).join(", ")}`;
}

export const dayNumber = (date: LocalDate): number => Number(date.slice(-2));

/** "Sunday 27 December". */
export const dayTitle = (date: LocalDate): string => `${weekdayOf(date)} ${sayDate(date).replace(/ \d{4}$/, "")}`;

/** The first line about one day, once it is open. */
export function aboutDay({ date, mark, did, leftOut, partly }: DayTile, today: LocalDate): string {
  switch (mark) {
    case "done": return partly ? sayPartly(partly) : `Done. Nice work.${leftOut ? ` ${LEFT_OUT}` : did ? "" : " No sets are saved for this day."}`;
    case "stopped": return "You stopped early, and that was the right thing to do.";
    case "skipped": return date === today ? "No workout today. That is okay." : "You missed this one. That happens.";
    case "planned": return date === today ? "This one is still to come." : "Not logged yet.";
    case "rest": return "Rest day.";
    case "none": return "No workout on this day.";
  }
}

const FELT: Record<Felt, string> = { easy: "It felt easy.", right: "It felt just right.", hard: "It felt hard." };
export const sayFelt = (felt: Felt): string => FELT[felt];

const MOST_MOVES = 5;

/** One half of the plan card. */
export function planOf({ mark, workout, did }: DayPlan): { title: string; note?: string; moves: { name: string; target: string }[]; more: number } {
  const without = (title: string) => ({ title, moves: [], more: 0 });
  const some = (all: { name: string; target: string }[]) => ({ moves: all.slice(0, MOST_MOVES), more: Math.max(0, all.length - MOST_MOVES) });
  const done = did?.map(({ name, amounts }) => ({ name, target: amounts }));
  // After pain, only what was done and nothing about the rest. First, because without a log its state is "skipped".
  if (workout && mark === "stopped") return { title: workout.name ?? TYPE_NAMES[workout.type], note: STOPPED_EARLY, ...some(done ?? []) };
  if (!workout || workout.state === "skipped") return without(mark === "rest" ? "Rest day" : "No workout");
  const title = workout.name ?? TYPE_NAMES[workout.type];
  return { title, ...(mark === "done" && { note: "Done" }), ...some((mark === "done" && done) || workout.moves) };
}
