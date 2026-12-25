import { DomainError } from "@/domain/errors";
import type { Id, UserDoc } from "@/domain/types";

const MAX_BYTES = 400_000;

/** The document as every store saves it. The store sets the version and the owner, never the caller. */
export function encodeDoc(doc: UserDoc, userId: Id, version: number): string {
  const json = JSON.stringify({ ...doc, userId, version });
  if (Buffer.byteLength(json) > MAX_BYTES) throw new DomainError("TOO_LARGE");
  return json;
}

/** Usage is counted in whole minutes, rounded up. */
export const wholeMinutes = (minutes: number): number => Math.max(0, Math.ceil(minutes));

/** How long a reserved call counts as live, in seconds since 1970: its minutes plus one more. */
export const liveUntil = (nowSeconds: number, minutes: number): number => nowSeconds + (minutes + 1) * 60;
