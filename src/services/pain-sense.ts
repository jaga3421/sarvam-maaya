import { DomainError } from "@/domain/errors";
import { isDenied } from "@/domain/commands";
import { painWords } from "@/domain/pain-words";
import { isPlainEffort } from "@/domain/plain-effort";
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
 * one needless tap is better than a missed faint. `isPlain` is only for words that are clearly no complaint: then no answer is a no.
 */
export async function soundsLikePain({ store, painSense, rate, countForAddress }: PainSenseDeps, actor: Actor & { kind: "user" }, note: string, isPlain = false): Promise<{ ask: boolean }> {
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
    return { ask: !isPlain };
  }
}

/**
 * Counted apart from the chat and the notes, so that a noisy room does not use up theirs. The address was counted with the sound.
 * As many as the pieces of sound in a day, see commands.ts. [TUNE]
 */
const ALOUD_A_DAY = { person: 200, app: 1_500 };

/**
 * Whether something said aloud in a workout, which no list of ours knows, sounds like pain. Ordinary effort is not asked
 * about, because the model takes it for pain. Without an answer it is "no", so that a service that is down does not open
 * the questions after every sentence: the words of our lists still do.
 */
export async function hearsPain({ painSense, rate }: Pick<PainSenseDeps, "painSense" | "rate">, { userId }: { userId: string }, said: string): Promise<boolean> {
  if (!/\p{L}{2}/u.test(said) || isPlainEffort(said) || isDenied(said)) return false;
  try {
    await countToday(rate, "aloud-sense", userId, ALOUD_A_DAY.person);
    await countToday(rate, "aloud-senses", "app", ALOUD_A_DAY.app);
    return isLikely(await painSense.signsIn(said));
  } catch {
    return false;
  }
}
