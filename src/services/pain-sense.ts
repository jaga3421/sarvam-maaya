import { painWords } from "@/domain/pain-words";
import type { PainSense } from "@/ports/pain-sense";
import type { RateStore } from "@/ports/rate";
import type { Actor } from "@/ports/store";

/** From this on, a note leads to the question. "Semma burn in the abs" got 0.80. [TUNE] */
export const LIKELY = 0.85;
const DAY_SECONDS = 86_400;
const A_DAY = { person: 60, app: 3_000 };

export interface PainSenseDeps { painSense: PainSense; rate: RateStore; countForAddress: () => Promise<unknown> }

/**
 * Whether a note sounds like pain, also in words that our list does not know. It can only lead to the question
 * "Did something hurt?". It never says that nothing hurts, and saves nothing. In any trouble the word list decides.
 */
export async function soundsLikePain({ painSense, rate, countForAddress }: PainSenseDeps, actor: Actor & { kind: "user" }, note: string): Promise<{ ask: boolean }> {
  if (painWords(note)) return { ask: true };
  try {
    // Throws over the limit.
    await countForAddress();
    if ((await rate.hit("pain-sense", actor.userId, DAY_SECONDS)) > A_DAY.person) return { ask: false };
    if ((await rate.hit("pain-senses", "app", DAY_SECONDS)) > A_DAY.app) return { ask: false };
    return { ask: (await painSense.likely(note)) >= LIKELY };
  } catch {
    // The adapter has logged the reason, without the note.
    return { ask: false };
  }
}
