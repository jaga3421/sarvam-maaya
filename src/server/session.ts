import { DomainError } from "@/domain/errors";
import type { Actor } from "@/ports/store";
import { getConfig } from "./config";
import { readCookie, unseal } from "./cookies";

// Routes pass their request. Pages call these without one.
// Read the cookie before the config: it tells Next.js that the page depends on the visitor,
// so the build never needs the config.

/** Whether this visitor has given the invite code, or none is needed. */
export async function isInvited(request?: Request): Promise<boolean> {
  const cookie = await readCookie("maaya_invite", request);
  return getConfig().inviteCode === null || unseal(cookie)?.inv === 1;
}

/** Whether the test pages may be shown to this visitor. */
export async function canOpenLab(): Promise<boolean> {
  return (await isInvited()) && getConfig().labEnabled;
}

/** The only place that makes a user actor. */
export async function getActor(request?: Request): Promise<Actor & { kind: "user" }> {
  const uid = unseal(await readCookie("maaya_session", request))?.uid;
  if (typeof uid !== "string") throw new DomainError("NOT_SIGNED_IN");
  return { kind: "user", userId: uid };
}
