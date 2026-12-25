import type { SessionStarted } from "@/contracts/session";
import { DomainError } from "@/domain/errors";
import type { Actor } from "@/ports/store";
import { getConfig } from "./config";
import { getStores } from "./container";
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

/**
 * Where a signed-in visitor belongs, or null when there is no session. It also looks for the person, because a
 * good cookie can outlive them, and sending such a visitor on would bring them straight back.
 */
export async function placeOfVisitor(): Promise<SessionStarted["next"] | null> {
  const uid = unseal(await readCookie("maaya_session"))?.uid;
  if (typeof uid !== "string") return null;
  const doc = await getStores().store.read({ kind: "user", userId: uid });
  return doc && (doc.profile ? "/app/home" : "/app/onboarding");
}
