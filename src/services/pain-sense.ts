import { DomainError } from "@/domain/errors";
import { painWords } from "@/domain/pain-words";
import type { PainSense, Signs } from "@/ports/pain-sense";
import type { RateStore } from "@/ports/rate";
import type { Actor, UserStore } from "@/ports/store";
import { countToday } from "./daily";

/**
 * From these on, a note leads to the question. [TUNE] For pain, "Semma burn in the abs" got 0.82. For fainting, the
 * highest ordinary note that the word list lets through got 0.21, and the lowest urgent one 0.32.
 */
export const LIKELY: Signs = { pain: 0.85, faint: 0.3 };
export const isLikely = ({ pain, faint }: Signs) => pain >= LIKELY.pain || faint >= LIKELY.faint;
const A_DAY = { person: 120, app: 5_000 };

export interface PainSenseDeps { store: Pick<UserStore, "read">; painSense: PainSense; rate: RateStore; countForAddress: () => Promise<unknown> }

/**
 * Whether a note sounds like pain or nearly fainting, also in words that our list does not know. It can only lead to the
 * question "Did something hurt?". It never says that nothing hurts, and saves nothing. Without an answer it asks:
 * one needless tap is better than a missed faint.
 */
export async function soundsLikePain({ store, painSense, rate, countForAddress }: PainSenseDeps, actor: Actor & { kind: "user" }, note: string): Promise<{ ask: boolean }> {
  if (painWords(note)) return { ask: true };
  // A session can outlive its person. Nothing is sent for one who is gone. A store that fails is no such answer.
  if ((await store.read(actor).catch(() => undefined)) === null) throw new DomainError("NOT_SIGNED_IN");
  try {
    // Each throws over its limit. The person comes first, so that one of them cannot use up a shared address.
    await countToday(rate, "pain-sense", actor.userId, A_DAY.person);
    await countForAddress();
    await countToday(rate, "pain-senses", "app", A_DAY.app);
    return { ask: isLikely(await painSense.signsIn(note)) };
  } catch {
    // Over a limit, or no answer. The adapter has logged the reason, without the note.
    return { ask: true };
  }
}
