import type { HomeView, WorkoutCard } from "@/contracts/calls";
import type { ProfileSaved } from "@/contracts/profile";
import type { LocalDate } from "@/domain/types";
import { TYPE_NAMES } from "../home/kind-words";
import { planDays } from "../onboarding/week";

export interface Day {
  date: LocalDate;
  /** "Today, 28 December". */
  name: string;
  /** "Strength", "Rest day" or "No workout". */
  about: string;
  /** "7:00 PM", while the workout is still to come. */
  clock: string | null;
  note: string | null;
  moves: WorkoutCard["moves"];
}

/** The next seven days. Today also shows a workout that is over, as home does. */
export function daysOf({ profile, home }: ProfileSaved): Day[] {
  return planDays({ profile, home }).map(({ date, name, workout, note }, ahead) => {
    const { mark, workout: ofToday } = ahead === 0 ? home.plan.today : { mark: null, workout: null };
    const card = ofToday ?? workout;
    const without = { date, name, clock: null, moves: [] };
    if (ofToday?.state === "skipped") return { ...without, about: "No workout", note: "No workout today. That is okay." };
    if (!card) {
      const isRest = note === "Rest" || mark === "rest";
      // Why nothing at all is planned stands above the days.
      return { ...without, about: isRest ? "Rest day" : "No workout", note: isRest || !hasWorkouts(home) || ahead > 0 ? null : note };
    }
    const about = card.name ?? TYPE_NAMES[card.type];
    // After pain, nothing about the moves.
    if (mark === "stopped") return { ...without, about, note: "Stopped early" };
    const isOver = card.state === "done";
    return { date, name, about, clock: isOver ? null : card.when.split(" at ").at(-1)!, note: isOver ? "Done" : null, moves: card.moves };
  });
}

export const hasWorkouts = ({ next }: Pick<HomeView, "next">): boolean => next !== null;
