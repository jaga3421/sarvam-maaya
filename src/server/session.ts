import { createHash } from "node:crypto";
import { AUTH_COOKIE } from "@/adapters/auth/session";
import type { AccountView, SessionStarted, SignInWays } from "@/contracts/session";
import { DomainError } from "@/domain/errors";
import type { UserDoc } from "@/domain/types";
import type { Actor } from "@/ports/store";
import { supabaseVisitor } from "./auth";
import { ConfigError, getAnyAgent, getConfig, getVoiceConfig, getVoiceHookSecret } from "./config";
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

/** Whether the chat can offer a live talk. */
export const canTalkLive = (): boolean => getAnyAgent() !== null;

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

/** The person of this request: with Supabase from its verified session, otherwise from our own signed cookie. */
async function visitorId(request?: Request): Promise<string | null> {
  const cookie = await readCookie("maaya_session", request);
  const { supabase } = getConfig();
  if (supabase) return (await supabaseVisitor(supabase))?.userId ?? null;
  const uid = unseal(cookie)?.uid;
  return typeof uid === "string" ? uid : null;
}

/** The only place that makes a user actor, apart from the route that signs somebody in. */
export async function getActor(request?: Request): Promise<Actor & { kind: "user" }> {
  const userId = await visitorId(request);
  if (userId === null) throw new DomainError("NOT_SIGNED_IN");
  return { kind: "user", userId };
}

/** What the sign-in page needs to sign somebody in at Supabase. All of it may be public. Null with the other stores. */
export function signInWays(): SignInWays | null {
  const { supabase } = getConfig();
  return supabase && { url: supabase.url, publishableKey: supabase.publishableKey, cookie: AUTH_COOKIE };
}

/** How this visitor is signed in. Null with the other stores, which have no accounts, and without a session. */
export async function accountOfVisitor(): Promise<AccountView | null> {
  const { supabase } = getConfig();
  const visitor = supabase && (await supabaseVisitor(supabase));
  return visitor && { ways: signInWays()!, email: visitor.isAnonymous ? null : visitor.email, isGuest: visitor.isAnonymous };
}

/** A mark that a browser may keep to recognise the same person. It cannot be turned back into the ID. */
export const ownerOf = ({ userId }: Actor): string => createHash("sha256").update(`push owner ${userId}`).digest("base64url");

/** For the pages that may still have something to send. Null without a session. */
export async function ownerOfVisitor(): Promise<string | null> {
  const userId = await visitorId();
  return userId === null ? null : ownerOf({ kind: "user", userId });
}

/**
 * Where a signed-in visitor belongs, or null when there is no session. It also looks for the person, because a
 * good cookie can outlive them, and sending such a visitor on would bring them straight back.
 */
export async function placeOfVisitor(): Promise<SessionStarted["next"] | null> {
  const userId = await visitorId();
  if (userId === null) return null;
  const doc = await getStores().store.read({ kind: "user", userId });
  return doc && placeOf(doc);
}
const placeOf = ({ profile }: UserDoc): SessionStarted["next"] => (profile ? "/app/home" : "/app/onboarding");

export interface Visitor {
  place: SessionStarted["next"]; owner: string;
  /** Empty before the setup is finished. */
  name: string;
  timeZone: string;
  isDemo: boolean; hasAccount: boolean;
  /** Asked for voice help during the workout. */
  wantsHandsFree: boolean;
}
/** What a page needs to know about its visitor. Null without a session, or when the person is gone. One read of the document. */
export async function visitor(): Promise<Visitor | null> {
  const cookie = await readCookie("maaya_session");
  const { supabase } = getConfig();
  const signedIn = supabase && (await supabaseVisitor(supabase));
  const userId = supabase ? signedIn?.userId : unseal(cookie)?.uid;
  if (typeof userId !== "string") return null;
  const actor: Actor = { kind: "user", userId };
  const doc = await getStores().store.read(actor);
  return doc && {
    place: placeOf(doc), owner: ownerOf(actor), name: doc.profile?.displayName ?? "", timeZone: doc.profile?.timeZone ?? "UTC", isDemo: doc.kind === "sample",
    hasAccount: signedIn?.isAnonymous === false, wantsHandsFree: doc.profile?.handsFree ?? false,
  };
}
