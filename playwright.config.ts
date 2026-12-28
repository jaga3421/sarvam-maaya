import { createECDH } from "node:crypto";
import { defineConfig } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3390);
const origin = `http://localhost:${port}`;

/** Set by scripts/browser-tests.mts, which has built the app already: the private push key that belongs to that build. */
const builtWith = process.env.E2E_BUILT_WITH;

// Made for this run only. The tests never reach a push service.
const pushKeys = createECDH("prime256v1");
if (builtWith) pushKeys.setPrivateKey(builtWith, "base64url");
else pushKeys.generateKeys();

/** `pnpm test:db pnpm test:e2e signin.spec` runs the app with Supabase, on stand-ins on this machine. */
const { SUPABASE_TEST_URL, SUPABASE_TEST_PUBLISHABLE_KEY, SUPABASE_TEST_SECRET_KEY, KV_TEST_URL, KV_TEST_TOKEN } = process.env;
const store: Record<string, string> = SUPABASE_TEST_URL
  ? {
      STORE: "supabase", NEXT_PUBLIC_SUPABASE_URL: SUPABASE_TEST_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: SUPABASE_TEST_PUBLISHABLE_KEY!,
      SUPABASE_SECRET_KEY: SUPABASE_TEST_SECRET_KEY!, KV_REST_API_URL: KV_TEST_URL!, KV_REST_API_TOKEN: KV_TEST_TOKEN!,
    }
  : { STORE: "memory", NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: "" };

/** `E2E_REAL=1` uses the real Sarvam with the key of this machine: real speech, real ears and the real model. It costs credit. */
const sarvam: Record<string, string> = process.env.E2E_REAL === "1"
  ? { SARVAM_FAKE: "0", SARVAM_API_KEY: process.env.SARVAM_API_KEY || process.env.sarvam_key || "" }
  : { SARVAM_FAKE: "1", SARVAM_API_KEY: "" };

// Next.js also loads the local env files, but a name set here wins, even when it is empty.
// So a run has the real key only when it asks for it, and never depends on other local settings.
export const env = {
  ...store,
  RING: "after",
  APP_ORIGIN: origin,
  SESSION_SECRET: "test-only-session-secret-that-is-long-enough-000",
  INVITE_REQUIRED: "1",
  INVITE_CODE: "test-invite",
  ...sarvam,
  SARVAM_ORG_ID: "",
  SARVAM_WORKSPACE_ID: "",
  SARVAM_PRE_AGENT_ID: "",
  SARVAM_PRE_AGENT_VERSION: "",
  SARVAM_ANY_AGENT_ID: "",
  SARVAM_ANY_AGENT_VERSION: "",
  VOICE_HOOK_SECRET: "",
  sarvam_key: "",
  SARVAM_VOICE_API_KEY: "",
  sarvam_voice_key: "",
  ENGINE_PRE: "scripted",
  ENGINE_POST: "scripted",
  VOICE_ENABLED: "0",
  LAB_ENABLED: "1",
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: pushKeys.getPublicKey("base64url"),
  VAPID_PRIVATE_KEY: pushKeys.getPrivateKey("base64url").padStart(43, "A"),
};

/** A second server from the same build, on the next port, whose calls can go live. The tests play the voice service. */
const voicePort = port + 1;
export const VOICE = { origin: `http://localhost:${voicePort}`, hookSecret: "test-only-hook-secret-that-is-long-enough-00000" };
const voiceEnv = {
  ...env, SARVAM_FAKE: "1", APP_ORIGIN: VOICE.origin, ENGINE_PRE: "voice_agent", VOICE_ENABLED: "1", VOICE_BUILD_LIMIT_MINUTES: "5000",
  VOICE_HOOK_SECRET: VOICE.hookSecret, SARVAM_ORG_ID: "test-org", SARVAM_WORKSPACE_ID: "test-workspace",
  SARVAM_PRE_AGENT_ID: "test-agent", SARVAM_PRE_AGENT_VERSION: "1",
  ENGINE_POST: "voice_agent", SARVAM_POST_AGENT_ID: "test-second-agent", SARVAM_POST_AGENT_VERSION: "1",
  SARVAM_ANY_AGENT_ID: "test-third-agent", SARVAM_ANY_AGENT_VERSION: "1",
};

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results",
  forbidOnly: true,
  workers: 1,
  use: {
    baseURL: origin,
    // The installed Google Chrome, so no browser download is needed.
    channel: "chrome",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "phone", use: { viewport: { width: 360, height: 740 } } },
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
  ],
  // They start in this order, so the second one finds the build.
  webServer: [
    { command: `${builtWith ? "" : "pnpm exec next build && "}pnpm exec next start --port ${port}`, url: origin, env, timeout: 180_000, reuseExistingServer: false },
    { command: `pnpm exec next start --port ${voicePort}`, url: VOICE.origin, env: voiceEnv, timeout: 60_000, reuseExistingServer: false },
  ],
});
