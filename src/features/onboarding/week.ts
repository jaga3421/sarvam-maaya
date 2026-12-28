import type { HomeView, WorkoutCard } from "@/contracts/calls";
import type { ProfileSaved } from "@/contracts/profile";
import { LIMITS } from "@/domain/limits";
import { leftOut, pickMoves } from "@/domain/plan";
import { addDays, localDate, weekday } from "@/domain/time";
import type { LocalDate, Profile, WorkoutType } from "@/domain/types";

export interface PlanDay { date: LocalDate; name: string; workout: WorkoutCard | null; note: string }

const format = (date: LocalDate, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

const TYPES: WorkoutType[] = ["calisthenics", "yoga", "resistance"];

/** The next seven days, each with its workout or the reason why there is none. */
export function planDays({ profile, home }: ProfileSaved): PlanDay[] {
  const today = localDate(home.serverNow, home.timeZone);
  const isNothingSafe = TYPES.every((type) => pickMoves(profile, type).length === 0);
  const cards = [home.next, ...home.upcoming];
  return Array.from({ length: LIMITS.planDays }, (_, ahead) => {
    const date = addDays(today, ahead);
    const day = ahead === 0 ? "Today" : ahead === 1 ? "Tomorrow" : format(date, { weekday: "long" });
    const isRest = profile.restDays.includes(weekday(date));
    return {
      date, name: `${day}, ${format(date, { day: "numeric", month: "long" })}`,
      workout: cards.find((card) => card?.date === date) ?? null,
      note: isRest ? "Rest" : ahead === 0 && hasPassed(profile, home) ? "Your workout time has passed for today."
        : isNothingSafe ? "Nothing planned. No move is safe for you now." : "Nothing planned.",
    };
  });
}

const hasPassed = (profile: Profile, { serverNow, timeZone }: HomeView): boolean =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(new Date(serverNow)) >= profile.workoutTime;

/** The moves this person does not get, together under each reason. */
export function reasons(profile: Profile): { why: string; names: string[] }[] {
  const groups = new Map<string, string[]>();
  for (const { name, why } of leftOut(profile)) groups.set(why, [...(groups.get(why) ?? []), name]);
  return [...groups].map(([why, names]) => ({ why, names }));
}
