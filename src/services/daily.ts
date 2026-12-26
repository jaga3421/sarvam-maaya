import { DomainError } from "@/domain/errors";
import type { RateStore } from "@/ports/rate";

export const DAY_SECONDS = 86_400;

/** Counts one use in a limit of a day. Over it, the refusal says to come back tomorrow and not in a few minutes. */
export async function countToday(rate: RateStore, name: string, who: string, most: number): Promise<void> {
  if ((await rate.hit(name, who, DAY_SECONDS)) > most) throw new DomainError("RATE_LIMITED", { window: "day" });
}
