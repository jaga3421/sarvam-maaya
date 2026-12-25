import { createECDH } from "node:crypto";
import { defineConfig } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3390);
const origin = `http://localhost:${port}`;

// Made for this run only. The tests never reach a push service.
const pushKeys = createECDH("prime256v1");
pushKeys.generateKeys();

// Next.js also loads the local env files, but a name set here wins, even when it is empty.
// So a run never has the real key and never depends on local settings.
const env = {
  STORE: "memory",
  RING: "after",
  APP_ORIGIN: origin,
  SESSION_SECRET: "test-only-session-secret-that-is-long-enough-000",
  INVITE_REQUIRED: "1",
  INVITE_CODE: "test-invite",
  SARVAM_FAKE: "1",
  SARVAM_API_KEY: "",
  sarvam_key: "",
  ENGINE_PRE: "scripted",
  ENGINE_POST: "scripted",
  VOICE_ENABLED: "0",
  LAB_ENABLED: "1",
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: pushKeys.getPublicKey("base64url"),
  VAPID_PRIVATE_KEY: pushKeys.getPrivateKey("base64url").padStart(43, "A"),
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
  webServer: {
    command: `pnpm exec next build && pnpm exec next start --port ${port}`,
    url: origin,
    env,
    timeout: 180_000,
    reuseExistingServer: false,
  },
});
