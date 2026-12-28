import { expect, it } from "vitest";
import { main } from "../../scripts/ready";

const SECRET = "test-only-secret-that-is-long-enough-00000000000";
const GOOD: Record<string, string> = {
  STORE: "supabase", RING: "cron", APP_ORIGIN: "https://app.example", SESSION_SECRET: SECRET, INVITE_REQUIRED: "1", INVITE_CODE: "made-up-code",
  KV_REST_API_URL: "https://redis.example", KV_REST_API_TOKEN: "made-up-token", NEXT_PUBLIC_VAPID_PUBLIC_KEY: "made-up-public", VAPID_PRIVATE_KEY: "made-up-private",
  SARVAM_API_KEY: "made-up-key", SARVAM_VOICE_API_KEY: "made-up-voice-key", SARVAM_ORG_ID: "made-up-org", SARVAM_WORKSPACE_ID: "made-up-space",
  SARVAM_PRE_AGENT_ID: "made-up-pre", SARVAM_PRE_AGENT_VERSION: "3", SARVAM_POST_AGENT_ID: "made-up-post", SARVAM_POST_AGENT_VERSION: "4", VOICE_HOOK_SECRET: SECRET,
  ENGINE_PRE: "voice_agent", ENGINE_POST: "voice_agent", VOICE_ENABLED: "1", NEXT_PUBLIC_SUPABASE_URL: "https://db.example",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "made-up-publishable", SUPABASE_SECRET_KEY: "made-up-secret-key", CRON_SECRET: "made-up-timer",
};
async function run(env: Record<string, string>) {
  const lines: string[] = [];
  const code = await main(env, (line) => lines.push(line));
  return { code, lines, lineOf: (name: string) => lines.filter((line) => line.split(" ")[0] === name).map((line) => line.replace(/ {2,}/, " ")) };
}

it("is content when everything is there, and names each setting once", async () => {
  const { code, lines, lineOf } = await run(GOOD);
  expect([code, lines.at(-1)]).toEqual([0, "All settings are there."]);
  for (const name of Object.keys(GOOD)) expect(lineOf(name)).toEqual([`${name} set`]);
  for (const name of ["SARVAM_FAKE", "LAB_ENABLED", "FCM_SERVICE_ACCOUNT"]) expect(lineOf(name)).toEqual([`${name} not set, the default is fine`]);
  // These two are not in the environment, so nothing here can see them.
  expect(lines.at(-2)).toMatch(/vault.*app_url and cron_secret/);
  expect((await run({ ...GOOD, LAB_ENABLED: "0" })).lineOf("LAB_ENABLED")).toEqual(["LAB_ENABLED set"]);
});

it.each(Object.keys(GOOD))("fails without %s, and names only that", async (name) => {
  const { code, lines, lineOf } = await run({ ...GOOD, [name]: " " });
  expect(code).toBe(1);
  expect(lineOf(name)[0]).toMatch(/ MISSING/);
  expect(lines.filter((line) => /MISSING|MALFORMED/.test(line))).toHaveLength(1);
});

it.each([
  ["INVITE_CODE", "short12", "must have at least 8 characters"], ["APP_ORIGIN", "https://app.example/path", "must be an http or https origin with no path"],
  ["APP_ORIGIN", "http://app.example", "must be an https address that others can reach"], ["APP_ORIGIN", "https://localhost:3000", "must be an https address that others can reach"],
  ["KV_REST_API_URL", "http://redis.example", "must be an https address"], ["KV_REST_API_URL", "http://127.0.0.1:8079", "must be an https address that others can reach"],
  ["NEXT_PUBLIC_SUPABASE_URL", "db.example", "must be an https address"], ["SESSION_SECRET", "short", "must be at least 32 random bytes"],
  ["SARVAM_PRE_AGENT_VERSION", "latest", "must be a whole number"], ["LAB_ENABLED", "yes", "must be 0 online"], ["LAB_ENABLED", "1", "must be 0 online"],
  ["STORE", "memory", "must be supabase online"], ["RING", "after", "must be cron online"], ["SARVAM_FAKE", "1", "must be 0 online"], ["ENGINE_POST", "scripted", "must be voice_agent online"],
])("says which rule %s breaks with %s", async (name, value, rule) => {
  const { code, lineOf } = await run({ ...GOOD, [name]: value });
  expect(code).toBe(1);
  expect(lineOf(name)).toEqual([`${name} MALFORMED: ${rule}`]);
});

it("is also content without a code, when the app is open to everybody", async () => {
  const { INVITE_CODE: _, ...rest } = GOOD;
  expect((await run({ ...rest, INVITE_REQUIRED: "0" })).code).toBe(0);
});

it("needs both names of the live talk at any time, or none", async () => {
  expect((await run(GOOD)).lineOf("SARVAM_ANY_AGENT_ID")).toEqual(["SARVAM_ANY_AGENT_ID not set, the default is fine"]);
  const { code, lineOf } = await run({ ...GOOD, SARVAM_ANY_AGENT_ID: "made-up-any" });
  expect([code, lineOf("SARVAM_ANY_AGENT_VERSION")[0]]).toEqual([1, expect.stringContaining("MISSING")]);
  expect((await run({ ...GOOD, SARVAM_ANY_AGENT_ID: "made-up-any", SARVAM_ANY_AGENT_VERSION: "1" })).code).toBe(0);
});

it("takes the older names of the two keys", async () => {
  const { SARVAM_API_KEY, SARVAM_VOICE_API_KEY, ...rest } = GOOD;
  expect((await run({ ...rest, sarvam_key: SARVAM_API_KEY!, sarvam_voice_key: SARVAM_VOICE_API_KEY! })).code).toBe(0);
});

it("never prints a value", async () => {
  const names = [...Object.keys(GOOD), "SARVAM_FAKE", "LAB_ENABLED", "VOICE_BUILD_LIMIT_MINUTES"];
  const { lines } = await run(Object.fromEntries(names.map((name) => [name, "LEAKED value"])));
  expect(lines.join()).not.toContain("LEAKED");
  const good = (await run(GOOD)).lines.join();
  for (const value of Object.values(GOOD).filter((one) => one.length > 11)) expect(good).not.toContain(value);
});
