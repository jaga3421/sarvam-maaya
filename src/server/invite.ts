import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { DomainError } from "@/domain/errors";
import { addressMark } from "./address";
import { getConfig } from "./config";
import { getStores } from "./container";

const WRONG_CODES = 10;
const WINDOW_SECONDS = 10 * 60;
/** Wrong codes from everywhere in one window. High, because over it nobody new gets in for a while. [TUNE] */
const WRONG_CODES_IN_ALL = 500;

const digest = (text: string): Buffer => createHash("sha256").update(text).digest();

/** Goes into the cookie, so that a new code ends the old invites. Null when no code is needed. */
export function inviteMark(): string | null {
  const { inviteCode, sessionSecret } = getConfig();
  return inviteCode === null ? null : createHmac("sha256", sessionSecret).update(`invite:${inviteCode}`).digest("base64url");
}

/** Throws INVITE_WRONG, or RATE_LIMITED after too many wrong codes from one address or from everywhere. */
export async function checkInvite(request: Request, code: string): Promise<void> {
  const { inviteCode } = getConfig();
  if (inviteCode === null) return;

  const who = addressMark(request);
  const { rate } = getStores();
  // Counted before comparing, so that many tries at the same moment cannot slip past.
  const tries = await rate.hit("invite", who, WINDOW_SECONDS);
  const wrongBefore = tries - 1;
  if (wrongBefore > WRONG_CODES) throw new DomainError("RATE_LIMITED");
  if ((await rate.hit("invites", "app", WINDOW_SECONDS)) > WRONG_CODES_IN_ALL) throw new DomainError("RATE_LIMITED");
  if (!timingSafeEqual(digest(code), digest(inviteCode))) {
    throw new DomainError(tries > WRONG_CODES ? "RATE_LIMITED" : "INVITE_WRONG");
  }
  await Promise.all([rate.undo("invite", who), rate.undo("invites", "app")]);
}
