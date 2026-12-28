import type { WorkoutView } from "@/contracts/calls";
import { localDate } from "@/domain/time";
import type { Instant } from "@/domain/types";
import type { DoneSets } from "../workout/progress";

interface Finished {
  workout: Pick<WorkoutView, "date" | "items">; done: DoneSets;
  /** Something hurt since this page was opened. */
  isHurt: boolean;
  isOnline: boolean;
  /** The sets are in the storage of this device, where the chat reads them. */
  isKept: boolean;
  now: Instant; timeZone: string;
}

/**
 * Whether the sets of a finished workout are checked in the chat. If not, the log opens in place, which needs nothing
 * but the page. The chat only knows the workout of today, so one that ended after midnight stays here. A move with sets
 * that is not in the workout any more was taken out after a pain, also when that was before a reload.
 */
export function opensInChat({ workout, done, isHurt, isOnline, isKept, now, timeZone }: Finished): boolean {
  const hasLostMove = Object.entries(done).some(([id, sets]) => sets.length > 0 && !workout.items.some(({ exerciseId }) => exerciseId === id));
  return isOnline && isKept && !isHurt && !hasLostMove && workout.date === localDate(now, timeZone);
}
