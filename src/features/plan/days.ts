import type { HomeView, WorkoutCard } from "@/contracts/calls";
import type { ProfileSaved } from "@/contracts/profile";
import type { LocalDate } from "@/domain/types";
import { REST_WELL, STOPPED_EARLY, TYPE_NAMES } from "../home/kind-words";
import { EASY_DAY } from "../home/words";
import { planDays } from "../onboarding/week";

export interface Day {
  date: LocalDate;
  /** "Today, 28 December". */
  name: string;
  /** "Body strength", "Rest day" or "No workout". */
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
    const { movedTo = null, isHurt = false } = ahead === 0 ? home.plan.today : {};
    const card = ofToday ?? workout;
    const without = { date, name, clock: null, moves: [] };
    // After pain, nothing about the moves. First, because without a log its state is "skipped".
    if (card && mark === "stopped") return { ...without, about: card.name ?? TYPE_NAMES[card.type], note: STOPPED_EARLY };
    if (ofToday?.state === "skipped") {
      if (mark === "skipped") return { ...without, about: "No workout", note: "No workout today. That is okay." };
      // Closed by a pain report before it began, or for a new rest day.
      return { ...without, about: mark === "rest" ? "Rest day" : "No workout", note: isHurt ? REST_WELL : null };
    }
    if (!card && movedTo) return { ...without, about: "No workout", note: `You moved it to ${movedTo}.` };
    if (!card) {
      const isRest = note === "Rest" || mark === "rest";
      // Why nothing at all is planned stands above the days.
      return { ...without, about: isRest ? "Rest day" : "No workout", note: isRest || !hasWorkouts(home) || ahead > 0 ? null : note };
    }
    const about = card.name ?? TYPE_NAMES[card.type];
    const isOver = card.state === "done";
    return { date, name, about, clock: isOver ? null : card.when.split(" at ").at(-1)!, note: isOver ? "Done" : card.isEasy ? EASY_DAY : null, moves: card.moves };
  });
}

export const hasWorkouts = ({ next }: Pick<HomeView, "next">): boolean => next !== null;
