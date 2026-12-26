import { DomainError } from "@/domain/errors";
import { LIMIT_ZONE } from "@/domain/limits";
import { localDate } from "@/domain/time";
import type { RateStore } from "@/ports/rate";

/** Longer than a day, so that a count never ends before its day does. */
const KEEP_SECONDS = 25 * 60 * 60;

export interface Counted { /** Takes it back, if nothing was used. It goes back to the day it was counted in. */ undo: () => Promise<void> }

/** A count belongs to one day in India, as the voice minutes do. So "tomorrow" is after midnight, however late it began. */
export const inToday = (who: string): string => `${localDate(new Date().toISOString(), LIMIT_ZONE)}:${who}`;

/** Counts one use in a limit of a day. Over it, the refusal says to come back tomorrow and not in a few minutes. */
export async function countToday(rate: RateStore, name: string, who: string, most: number): Promise<Counted> {
  const key = inToday(who);
  if ((await rate.hit(name, key, KEEP_SECONDS)) > most) throw new DomainError("RATE_LIMITED", { window: "day" });
  return { undo: () => rate.undo(name, key) };
}
