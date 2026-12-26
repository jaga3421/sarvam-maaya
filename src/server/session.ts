import { createHash } from "node:crypto";
import type { SessionStarted } from "@/contracts/session";
import { DomainError } from "@/domain/errors";
import type { Actor } from "@/ports/store";
import { ConfigError, getConfig, getVoiceConfig, getVoiceHookSecret } from "./config";
import { getStores } from "./container";
import { readCookie, unseal } from "./cookies";
import { inviteMark } from "./invite";

// Routes pass their request. Pages call these without one.
// Read the cookie before the config: it tells Next.js that the page depends on the visitor,
// so the build never needs the config.

/** Whether this visitor has given the invite code, or none is needed. */
export async function isInvited(request?: Request): Promise<boolean> {
  const cookie = await readCookie("maaya_invite", request);
  const mark = inviteMark();
  return mark === null || unseal(cookie)?.inv === mark;
}

/** Whether this visitor may use the test pages. */
export async function canOpenLab(request?: Request): Promise<boolean> {
  return (await isInvited(request)) && getConfig().labEnabled;
}

/** What still stops a live call, by the names of the settings and never their values. For the test page. */
export function voiceProblems(slot: "pre" | "post"): readonly string[] {
  const problems = getConfig().sarvamApiKey === null ? ["SARVAM_FAKE is 1, so no real call can be made"] : [];
  try {
    getVoiceConfig(slot);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    problems.push(...error.problems);
  }
  return problems;
}

/** What else a call needs to go live and to save what was agreed, beyond `voiceProblems`. */
export function liveCallProblems(slot: "pre" | "post"): readonly string[] {
  const { enginePre, enginePost, voiceEnabled } = getConfig();
  const [name, engine] = slot === "pre" ? ["ENGINE_PRE", enginePre] : ["ENGINE_POST", enginePost];
  const problems = [
    ...(engine === "voice_agent" ? [] : [`${name} is not voice_agent`]), ...(voiceEnabled ? [] : ["VOICE_ENABLED is not 1"]),
  ];
  try {
    getVoiceHookSecret();
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    problems.push(...error.problems);
  }
  return problems;
}

/** The only place that makes a user actor. */
export async function getActor(request?: Request): Promise<Actor & { kind: "user" }> {
  const uid = unseal(await readCookie("maaya_session", request))?.uid;
  if (typeof uid !== "string") throw new DomainError("NOT_SIGNED_IN");
  return { kind: "user", userId: uid };
}

/** A mark that a browser may keep to recognise the same person. It cannot be turned back into the ID. */
export const ownerOf = ({ userId }: Actor): string => createHash("sha256").update(`push owner ${userId}`).digest("base64url");

/** For the pages that may still have something to send. Null without a session. */
export async function ownerOfVisitor(): Promise<string | null> {
  const uid = unseal(await readCookie("maaya_session"))?.uid;
  return typeof uid === "string" ? ownerOf({ kind: "user", userId: uid }) : null;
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
