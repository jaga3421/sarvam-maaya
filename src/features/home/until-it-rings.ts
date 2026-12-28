import type { ActiveCall } from "@/contracts/calls";
import type { Id } from "@/domain/types";
import { ApiError } from "../request";

const LOOK_EVERY_MS = 300;
const LOOKS = 15;
/** For all looks together, because one alone can hang for much longer. */
const LIMIT_MS = 5_000;

/** The answer of `work`, or a TIMEOUT once `ms` are over. */
export async function within<T>(work: Promise<T>, ms = LIMIT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ApiError(0, "TIMEOUT", "This is taking too long. Check your internet and try again.", true)), ms);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The call rings just after the server's answer. The page for it opens once it does, or after a few seconds anyway. When
 * the server has not answered even once in that time, there is no page to open: then this fails.
 */
export async function untilItRings(look: () => Promise<ActiveCall>, callId: Id): Promise<Id> {
  let hasAnswer = false;
  let isOver = false;
  const looks = async (): Promise<Id> => {
    let failed: unknown;
    for (let count = 0; count < LOOKS && !isOver; count++) {
      try {
        const { call } = await look();
        hasAnswer = true;
        if (call) return call.id;
      } catch (error) {
        failed = error;
      }
      await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
    }
    if (hasAnswer) return callId;
    throw failed;
  };
  try {
    return await within(looks());
  } catch (error) {
    if (hasAnswer) return callId;
    throw error;
  } finally {
    isOver = true;
  }
}
