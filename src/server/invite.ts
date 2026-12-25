import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { DomainError } from "@/domain/errors";
import { getConfig } from "./config";
import { getStores } from "./container";

const WRONG_CODES = 10;
const WINDOW_SECONDS = 10 * 60;

const digest = (text: string): Buffer => createHash("sha256").update(text).digest();

/** Vercel sets these headers itself, so a visitor cannot choose them there. */
function addressOf(request: Request): string {
  return request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

/** Throws INVITE_WRONG, or RATE_LIMITED after more than 10 wrong codes from one address in 10 minutes. */
export async function checkInvite(request: Request, code: string): Promise<void> {
  const { inviteCode, sessionSecret } = getConfig();
  if (inviteCode === null) return;

  // Keyed, because a plain hash of an address is easy to turn back into the address.
  const who = createHmac("sha256", sessionSecret).update(`address:${addressOf(request)}`).digest("base64url");
  const { rate } = getStores();
  // Counted before comparing, so that many tries at the same moment cannot slip past.
  const tries = await rate.hit("invite", who, WINDOW_SECONDS);
  const wrongBefore = tries - 1;
  if (wrongBefore > WRONG_CODES) throw new DomainError("RATE_LIMITED");
  if (!timingSafeEqual(digest(code), digest(inviteCode))) {
    throw new DomainError(tries > WRONG_CODES ? "RATE_LIMITED" : "INVITE_WRONG");
  }
  await rate.undo("invite", who);
}
