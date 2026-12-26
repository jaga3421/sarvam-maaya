import { generateKeyPairSync } from "node:crypto";
import { expect, it } from "vitest";
import { ConfigError, readConfig, readFcmConfig, readPushConfig, readVoiceConfig, readVoiceHookSecret } from "@/server/config";

const rsaKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const base = {
  APP_ORIGIN: "http://localhost:3000",
  SESSION_SECRET: "test-only-session-secret-that-is-long-enough-000",
  INVITE_REQUIRED: "0",
  SARVAM_FAKE: "1",
};

function problems(read: () => unknown): readonly string[] {
  try {
    read();
  } catch (error) {
    if (error instanceof ConfigError) return error.problems;
    throw error;
  }
  return [];
}

it("fills in the defaults", () => {
  expect(readConfig(base)).toEqual({
    store: "memory",
    ring: "after",
    appOrigin: "http://localhost:3000",
    sessionSecret: base.SESSION_SECRET,
    inviteCode: null,
    kv: null,
    sarvamApiKey: null,
    enginePre: "scripted",
    enginePost: "scripted",
    voiceEnabled: false,
    voiceBuildLimitMinutes: 1000,
    labEnabled: false,
    supabase: null,
    cronSecret: null,
  });
});

it("names every missing variable at once", () => {
  expect(problems(() => readConfig({}))).toEqual([
    "INVITE_REQUIRED is missing",
    "APP_ORIGIN is missing",
    "SESSION_SECRET is missing",
    "SARVAM_API_KEY is missing",
  ]);
});

it("takes services without a certificate only on this machine", () => {
  const kv = (url: string) => problems(() => readConfig({ ...base, STORE: "kv", KV_REST_API_URL: url, KV_REST_API_TOKEN: "x" }));
  expect([kv("http://127.0.0.1:3000"), kv("https://a.test")]).toEqual([[], []]);
  for (const url of ["http://a.test", "http://127.0.0.1.a.test", "http://127.0.0.1@a.test", "ftp://127.0.0.1", "x"]) expect(kv(url)).toEqual(["KV_REST_API_URL must be an https address"]);
});

it("treats an empty value as missing", () => {
  expect(problems(() => readConfig({ ...base, SESSION_SECRET: " " }))).toEqual(["SESSION_SECRET is missing"]);
  expect(readConfig({ ...base, RING: "" }).ring).toBe("after");
});

it("never puts a value in the error", () => {
  const names = [
    "STORE", "RING", "APP_ORIGIN", "SESSION_SECRET", "INVITE_REQUIRED", "SARVAM_FAKE",
    "ENGINE_PRE", "ENGINE_POST", "VOICE_ENABLED", "VOICE_BUILD_LIMIT_MINUTES", "LAB_ENABLED",
  ];
  const env = Object.fromEntries(names.map((name) => [name, "LEAKED value"]));
  const found = problems(() => readConfig({ ...env, SARVAM_API_KEY: "LEAKED value" }));
  expect(found.map((problem) => problem.split(" ")[0]).toSorted()).toEqual(names.toSorted());
  expect(found.join()).not.toContain("LEAKED");
  expect(problems(() => readVoiceHookSecret({ VOICE_HOOK_SECRET: "LEAKED" })).join()).not.toContain("LEAKED");
});

it("reads SARVAM_API_KEY first, then sarvam_key", () => {
  const real = { ...base, SARVAM_FAKE: "0" };
  expect(readConfig({ ...real, SARVAM_API_KEY: "test-new", sarvam_key: "test-old" }).sarvamApiKey).toBe("test-new");
  expect(readConfig({ ...real, SARVAM_API_KEY: "", sarvam_key: "test-old" }).sarvamApiKey).toBe("test-old");
  expect(readConfig({ ...base, SARVAM_API_KEY: "test-new" }).sarvamApiKey).toBeNull();
});

it("refuses the memory store on Vercel", () => {
  expect(problems(() => readConfig({ ...base, VERCEL: "1" }))).toEqual(["STORE must not be memory on Vercel"]);
});

it("asks for what the chosen options need", () => {
  expect(problems(() => readConfig({ ...base, STORE: "kv" }))).toEqual([
    "KV_REST_API_URL is missing",
    "KV_REST_API_TOKEN is missing",
  ]);
  expect(problems(() => readConfig({ ...base, STORE: "supabase" }))).toEqual([
    "KV_REST_API_URL is missing",
    "KV_REST_API_TOKEN is missing",
    "NEXT_PUBLIC_SUPABASE_URL is missing",
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is missing",
    "SUPABASE_SECRET_KEY is missing",
  ]);
  expect(problems(() => readConfig({ ...base, INVITE_REQUIRED: "1" }))).toEqual(["INVITE_CODE is missing"]);
  expect(problems(() => readConfig({ ...base, INVITE_REQUIRED: "1", INVITE_CODE: "short" }))).toEqual(["INVITE_CODE must have at least 8 characters"]);
  expect(problems(() => readConfig({ ...base, RING: "cron" }))).toEqual(["CRON_SECRET is missing"]);
});

it.each(["localhost:3000", "https://a.test/path", "ftp://a.test", "https://user@a.test"])("refuses the origin %s", (value) => {
  expect(problems(() => readConfig({ ...base, APP_ORIGIN: value }))).toEqual([
    "APP_ORIGIN must be an http or https origin with no path",
  ]);
});

it("drops a closing slash from the origin", () => {
  expect(readConfig({ ...base, APP_ORIGIN: "https://a.test/" }).appOrigin).toBe("https://a.test");
});

it("refuses a short session secret", () => {
  expect(problems(() => readConfig({ ...base, SESSION_SECRET: "test-short" }))).toEqual([
    "SESSION_SECRET must be at least 32 random bytes",
  ]);
});

it("checks push and voice only when they are used", () => {
  expect(problems(() => readPushConfig({}))).toEqual([
    "NEXT_PUBLIC_VAPID_PUBLIC_KEY is missing",
    "VAPID_PRIVATE_KEY is missing",
  ]);
  const voice = { SARVAM_ORG_ID: "org", SARVAM_WORKSPACE_ID: "work", SARVAM_PRE_AGENT_ID: "agent", SARVAM_VOICE_API_KEY: "test-voice" };
  expect(problems(() => readVoiceConfig({ ...voice, SARVAM_PRE_AGENT_VERSION: "latest" }, "pre"))).toEqual([
    "SARVAM_PRE_AGENT_VERSION must be a whole number",
  ]);
  expect(readVoiceConfig({ ...voice, SARVAM_PRE_AGENT_VERSION: "3" }, "pre").agentVersion).toBe(3);
});

it("reads the account of Firebase only when it is there, and names no value of a broken one", () => {
  const encode = (value: unknown) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64");
  const file = { project_id: "made-up", client_email: "push@made-up.test", private_key: rsaKey };
  expect(readFcmConfig({})).toBeNull();
  expect(readFcmConfig({ FCM_SERVICE_ACCOUNT: " " })).toBeNull();
  expect(readFcmConfig({ FCM_SERVICE_ACCOUNT: encode(file) })).toEqual({ projectId: "made-up", clientEmail: "push@made-up.test", privateKey: rsaKey });
  const { private_key: _, ...noKey } = file;
  for (const broken of [JSON.stringify(file), encode("LEAKED"), encode(noKey), encode({ ...file, private_key: "LEAKED" }), encode("null")]) {
    expect(problems(() => readFcmConfig({ FCM_SERVICE_ACCOUNT: broken }))).toEqual([
      "FCM_SERVICE_ACCOUNT must be the JSON file of the service account, in base64 on one line",
    ]);
  }
});

it("takes only the voice key for voice, and none with the fakes", () => {
  const voice = { SARVAM_ORG_ID: "org", SARVAM_WORKSPACE_ID: "work", SARVAM_PRE_AGENT_ID: "agent", SARVAM_PRE_AGENT_VERSION: "3" };
  const keyOf = (env: Record<string, string>) => readVoiceConfig({ ...voice, ...env }, "pre").apiKey;
  expect(keyOf({ SARVAM_VOICE_API_KEY: "test-new", sarvam_voice_key: "test-old" })).toBe("test-new");
  expect(keyOf({ SARVAM_VOICE_API_KEY: "", sarvam_voice_key: "test-old" })).toBe("test-old");
  expect(problems(() => keyOf({ SARVAM_API_KEY: "test-normal", sarvam_key: "test-normal" }))).toEqual(["SARVAM_VOICE_API_KEY is missing"]);
  expect(keyOf({ SARVAM_FAKE: "1", SARVAM_VOICE_API_KEY: "test-new" })).toBeNull();
});
