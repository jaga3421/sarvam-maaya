import { DomainError } from "@/domain/errors";
import { addressMark } from "./address";
import { getStores } from "./container";

const DAY_SECONDS = 24 * 60 * 60;

/** A day for one address. Many people can share one, such as everybody at an event, so these are generous. [TUNE] */
const A_DAY = { sessions: 200, voiceLinks: 40, voiceNotes: 150, notes: 300 };

/** Counts one use for the address of this request. Throws RATE_LIMITED over the limit. Call `undo` if nothing was used. */
export async function countForAddress(request: Request, what: keyof typeof A_DAY): Promise<{ undo: () => Promise<void> }> {
  const { rate } = getStores();
  const [name, who] = [`address-${what}`, addressMark(request)];
  if ((await rate.hit(name, who, DAY_SECONDS)) > A_DAY[what]) throw new DomainError("RATE_LIMITED");
  return { undo: () => rate.undo(name, who) };
}
