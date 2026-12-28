import { createPrivateKey } from "node:crypto";
import { z } from "zod";
import type { VoiceSlot } from "@/services/voice-link";

// The only server file that reads process.env. Each reader runs on first use, never at import,
// because the intro page must build and load with no product variables set.
// Errors name the variable and the rule. They never contain a value.

type Env = Record<string, string | undefined>;

export class ConfigError extends Error {
  override name = "ConfigError";
  constructor(readonly problems: readonly string[]) {
    super(`Configuration problem: ${problems.join("; ")}`);
  }
}

const flag = z.enum(["0", "1"], "must be 0 or 1").transform((value) => value === "1");
const text = z.string();
/** Shorter ones can be guessed. */
const inviteCode = z.string().min(8, "must have at least 8 characters");
const count = z.string().regex(/^\d{1,6}$/, "must be a whole number").transform(Number);
const engine = z.enum(["voice_agent", "press_to_talk", "scripted"], "must be voice_agent, press_to_talk or scripted");
const origin = z
  .string()
  .regex(/^https?:\/\/[^/?#@\s]+\/?$/, "must be an http or https origin with no path")
  .refine((value) => URL.canParse(value), "must be an http or https origin with no path")
  .transform((value) => new URL(value).origin);
/** A test runs its own services on this machine, and those have no certificate. */
const isOnThisMachine = ({ protocol, hostname }: URL): boolean => protocol === "http:" && hostname === "127.0.0.1";
const httpsUrl = z
  .string()
  .refine((value) => URL.canParse(value) && (new URL(value).protocol === "https:" || isOnThisMachine(new URL(value))), "must be an https address");
const secret = z
  .string()
  .regex(/^[A-Za-z0-9_-]+={0,2}$/, "must be base64url")
  .refine((value) => Buffer.from(value, "base64url").length >= 32, "must be at least 32 random bytes");

/** How it stands with one name, for `pnpm ready`. `rule` says what is wrong, and never the value. */
export interface Check { name: string; state: "set" | "default" | "missing" | "malformed"; rule?: string }

/** Reads names one by one and collects every problem, so one error lists them all. */
class Reader {
  private readonly problems: string[] = [];
  constructor(private readonly env: Env, private readonly checks: Check[] = []) {}

  /** An empty value counts as not set. */
  raw(name: string): string | undefined {
    return this.env[name]?.trim() || undefined;
  }

  /** `older` is another name that also works. */
  read<T>(name: string, schema: z.ZodType<T, string>, { fallback, older }: { fallback?: string; older?: string } = {}): T {
    const given = this.raw(name) ?? (older && this.raw(older));
    const value = given ?? fallback;
    if (value !== undefined) {
      const result = schema.safeParse(value);
      if (result.success) {
        this.checks.push({ name, state: given === undefined ? "default" : "set" });
        return result.data;
      }
      const rule = result.error.issues[0]?.message ?? "is not valid";
      this.checks.push({ name, state: "malformed", rule });
      this.problem(`${name} ${rule}`);
    } else {
      this.checks.push({ name, state: "missing" });
      this.problem(`${name} is missing`);
    }
    // This placeholder never gets out: done() throws when there is any problem.
    return undefined as T;
  }

  problem(text: string): void {
    this.problems.push(text);
  }

  done<T>(config: T): T {
    if (this.problems.length > 0) throw new ConfigError(this.problems);
    return config;
  }
}

/** What every product request needs. Each reader also notes how it stands with every name, if it gets a list for that. */
export function readConfig(env: Env, checks?: Check[]) {
  const r = new Reader(env, checks);

  const store = r.read("STORE", z.enum(["memory", "kv", "supabase"], "must be memory, kv or supabase"), { fallback: "memory" });
  if (store === "memory" && r.raw("VERCEL")) r.problem("STORE must not be memory on Vercel");
  const ring = r.read("RING", z.enum(["after", "cron"], "must be after or cron"), { fallback: "after" });
  const inviteRequired = r.read("INVITE_REQUIRED", flag);
  const sarvamFake = r.read("SARVAM_FAKE", flag, { fallback: "0" });

  return r.done({
    store,
    ring,
    appOrigin: r.read("APP_ORIGIN", origin),
    sessionSecret: r.read("SESSION_SECRET", secret),
    /** null when no invite code is needed. */
    inviteCode: inviteRequired ? r.read("INVITE_CODE", inviteCode) : null,
    /** Supabase keeps the people, and Redis the counters of tries. */
    kv: store === "kv" || store === "supabase" ? { url: r.read("KV_REST_API_URL", httpsUrl), token: r.read("KV_REST_API_TOKEN", text) } : null,
    /** null when the fakes are in use, so a real call cannot be made by mistake. */
    sarvamApiKey: sarvamFake ? null : r.read("SARVAM_API_KEY", text, { older: "sarvam_key" }),
    enginePre: r.read("ENGINE_PRE", engine, { fallback: "scripted" }),
    enginePost: r.read("ENGINE_POST", engine, { fallback: "scripted" }),
    voiceEnabled: r.read("VOICE_ENABLED", flag, { fallback: "0" }),
    voiceBuildLimitMinutes: r.read("VOICE_BUILD_LIMIT_MINUTES", count, { fallback: "1000" }),
    labEnabled: r.read("LAB_ENABLED", flag, { fallback: "0" }),
    supabase:
      store === "supabase"
        ? {
            url: r.read("NEXT_PUBLIC_SUPABASE_URL", httpsUrl),
            publishableKey: r.read("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", text),
            secretKey: r.read("SUPABASE_SECRET_KEY", text),
          }
        : null,
    cronSecret: ring === "cron" ? r.read("CRON_SECRET", text) : null,
  });
}

/** Needed only to send a push. */
export function readPushConfig(env: Env, checks?: Check[]) {
  const r = new Reader(env, checks);
  return r.done({
    publicKey: r.read("NEXT_PUBLIC_VAPID_PUBLIC_KEY", text),
    privateKey: r.read("VAPID_PRIVATE_KEY", text),
  });
}

/** The file of a service account that Firebase gives out, in base64 on one line. */
const serviceAccount = z.string().transform((value, ctx) => {
  try {
    const file = JSON.parse(Buffer.from(value, "base64").toString("utf8")) as Record<string, unknown>;
    const [projectId, clientEmail, privateKey] = [file.project_id, file.client_email, file.private_key].map((part) => (typeof part === "string" ? part : ""));
    if (projectId && clientEmail && privateKey && createPrivateKey(privateKey).asymmetricKeyType === "rsa") return { projectId, clientEmail, privateKey };
  } catch { /* the rule says it, without what is inside */ }
  ctx.addIssue({ code: "custom", message: "must be the JSON file of the service account, in base64 on one line" });
  return z.NEVER;
});

/** Needed only to ring the Android app. Null without it: then that part is off. */
export function readFcmConfig(env: Env, checks?: Check[]) {
  const name = "FCM_SERVICE_ACCOUNT";
  const r = new Reader(env, checks);
  if (r.raw(name)) return r.done(r.read(name, serviceAccount));
  checks?.push({ name, state: "default" });
  return null;
}

const AGENT = { pre: "SARVAM_PRE_AGENT", post: "SARVAM_POST_AGENT", any: "SARVAM_ANY_AGENT" };

/** Needed only for a live voice call in that slot. "any" is the talk at any time, which works without the other two. */
export function readVoiceConfig(env: Env, slot: VoiceSlot, checks?: Check[]) {
  const r = new Reader(env, checks);
  const prefix = AGENT[slot];
  return r.done({
    /** Voice Agents refuse the key of the other products, so that one is never used here. null when the fakes are in use. */
    apiKey: r.raw("SARVAM_FAKE") === "1" ? null : r.read("SARVAM_VOICE_API_KEY", text, { older: "sarvam_voice_key" }),
    orgId: r.read("SARVAM_ORG_ID", text),
    workspaceId: r.read("SARVAM_WORKSPACE_ID", text),
    agentId: r.read(`${prefix}_ID`, text),
    agentVersion: r.read(`${prefix}_VERSION`, count),
  });
}

/** Needed only by the routes that the voice agent calls. */
export function readVoiceHookSecret(env: Env, checks?: Check[]): string {
  const r = new Reader(env, checks);
  return r.done(r.read("VOICE_HOOK_SECRET", secret));
}

export type Config = ReturnType<typeof readConfig>;
export type PushConfig = ReturnType<typeof readPushConfig>;
export type FcmConfig = NonNullable<ReturnType<typeof readFcmConfig>>;
export type VoiceConfig = ReturnType<typeof readVoiceConfig>;

/** Reads once, on first use. A failed read is not kept. */
function once<T>(read: () => T): () => T {
  let saved: { value: T } | undefined;
  return () => (saved ??= { value: read() }).value;
}

const voice = {
  pre: once(() => readVoiceConfig(process.env, "pre")),
  post: once(() => readVoiceConfig(process.env, "post")),
  any: once(() => readVoiceConfig(process.env, "any")),
};

export const isDevelopment = (): boolean => process.env.NODE_ENV === "development";
export const getConfig = once(() => readConfig(process.env));
/** For the links in the intro page, which has to load without any setting. Then Next.js finds an address itself. */
export const siteAddress = (): URL | undefined => {
  const { success, data } = origin.safeParse(process.env.APP_ORIGIN?.trim());
  return success ? new URL(data) : undefined;
};
export const getPushConfig = once(() => readPushConfig(process.env));
export const getFcmConfig = once(() => readFcmConfig(process.env));
/** Whether a ring can get to the Android app. A broken setting counts as none, and a push to it names what is wrong. */
export function canRingApp(): boolean {
  try {
    return getFcmConfig() !== null;
  } catch (error) {
    if (error instanceof ConfigError) return false;
    throw error;
  }
}
export const getVoiceConfig = (slot: VoiceSlot): VoiceConfig => voice[slot]();
export const getVoiceHookSecret = once(() => readVoiceHookSecret(process.env));

/** The agent for a live talk at any time. Null while it is not set up or live calls are off: then nothing offers it. */
export function getAnyAgent(): { version: number } | null {
  if (!getConfig().voiceEnabled) return null;
  try {
    getVoiceHookSecret();
    return { version: getVoiceConfig("any").agentVersion };
  } catch (error) {
    if (error instanceof ConfigError) return null;
    throw error;
  }
}
