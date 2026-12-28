import { createHash, randomBytes } from "node:crypto";
import { fakeVoiceLinks } from "@/adapters/sarvam/fake";
import { sarvamVoiceLinks } from "@/adapters/sarvam/voice-link";
import { sarvamVoiceResults } from "@/adapters/sarvam/voice-results";
import { DomainError } from "@/domain/errors";
import type { CallKind } from "@/domain/types";
import type { VoiceLink } from "@/ports/voice";
import type { ResultDeps } from "@/services/call-results";
import type { VoiceDeps } from "@/services/voice";
import type { HookBody } from "@/services/voice-hooks";
import type { VoiceSlot } from "@/services/voice-link";
import { hasBearer } from "./bearer";
import { ConfigError, getAnyAgent, getConfig, getVoiceConfig, getVoiceHookSecret } from "./config";
import { getDeps, getStores } from "./container";
import { empty, json, readBody, route } from "./http";
import { getLanguageModel } from "./language";

/** A new link to the agent of this slot. From the fake when the fakes are in use. Throws ConfigError when a setting is missing. */
export function openVoiceLink(slot: VoiceSlot): Promise<VoiceLink> {
  const { apiKey, ...agent } = getVoiceConfig(slot);
  return (apiKey === null ? fakeVoiceLinks : sarvamVoiceLinks(apiKey)).open(agent);
}

/** Null when a setting is missing or wrong. The test page says which one. */
function setting<T>(read: () => T): T | null {
  try {
    return read();
  } catch (error) {
    if (error instanceof ConfigError) return null;
    throw error;
  }
}

/** A reminder is no call that somebody talks in. */
const SLOT: Record<CallKind, "pre" | "post" | null> = { pre_workout: "pre", post_workout: "post", reminder: null };

const hash = (value: string): string => createHash("sha256").update(value).digest("hex");

const agentFor: VoiceDeps["voice"]["agentFor"] = (kind) => {
  const { enginePre, enginePost, voiceEnabled } = getConfig();
  const slot = SLOT[kind];
  if (!slot || (slot === "pre" ? enginePre : enginePost) !== "voice_agent") return null;
  if (!voiceEnabled) return "off";
  // Without the secret the agent could save nothing that was agreed, so that is no call to offer.
  const agent = setting(() => getVoiceConfig(slot));
  return agent && setting(getVoiceHookSecret) ? { version: agent.agentVersion } : null;
};

export function getVoiceDeps() {
  return {
    ...getDeps(),
    usage: getStores().usage,
    notes: getStores().notes,
    tokens: {
      hash,
      make() {
        const value = randomBytes(16).toString("base64url");
        return { value, hash: hash(value) };
      },
    },
    voice: { agentFor, buildMinutes: getConfig().voiceBuildLimitMinutes },
  };
}

/** What a live talk at any time needs on top. */
export const getLiveTalkDeps = () => ({ ...getVoiceDeps(), rate: getStores().rate, agent: getAnyAgent() });

/** What the tool of the short call needs on top. */
export const getAdviceDeps = () => ({ rate: getStores().rate, model: getLanguageModel() });

/** For what is still missing after a call. With the fakes there is no service to ask. */
export function getResultDeps(): ResultDeps {
  return {
    ...getVoiceDeps(), rate: getStores().rate, model: getLanguageModel(),
    results(kind) {
      const slot = SLOT[kind];
      const agent = slot && setting(() => getVoiceConfig(slot));
      return agent?.apiKey ? (call) => sarvamVoiceResults(agent.apiKey!).find(agent, call) : null;
    },
  };
}

/** The largest honest request is a few hundred bytes. */
const HOOK_BYTES = 4_096;

const isAgent = (request: Request): boolean => hasBearer(request, setting(getVoiceHookSecret));

/** A route that only the voice agent may call. Nothing of the body is read before the secret fits. */
export const voiceHook = (name: string, work: (deps: ReturnType<typeof getVoiceDeps>, body: HookBody) => Promise<object | void>) =>
  route({ name, signedIn: false }, async ({ request }) => {
    if (!isAgent(request)) throw new DomainError("NOT_SIGNED_IN");
    const bytes = await readBody(request, HOOK_BYTES);
    let body: unknown;
    try {
      body = JSON.parse(bytes.toString("utf8"));
    } catch {
      body = null;
    }
    // Without an object there is no token either.
    if (typeof body !== "object" || body === null || Array.isArray(body)) throw new DomainError("NOT_FOUND");
    const reply = await work(getVoiceDeps(), body as HookBody);
    return reply ? json(reply) : empty();
  });
