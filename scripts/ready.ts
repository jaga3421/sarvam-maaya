import { type Check, ConfigError, readConfig, readFcmConfig, readPushConfig, readVoiceConfig, readVoiceHookSecret } from "@/server/config";

// `pnpm ready`: is every setting there for going online with Supabase and Redis, live calls, push and the timer? It looks
// only at the environment it is started with, asks no service, and prints names and rules, never a value.

type Env = Record<string, string | undefined>;

/** Online these have one right choice. The rules for all other names are in config.ts. */
const CHOICES: Env = {
  STORE: "supabase", RING: "cron", INVITE_REQUIRED: "1", SARVAM_FAKE: "0", LAB_ENABLED: "0", ENGINE_PRE: "voice_agent", ENGINE_POST: "voice_agent", VOICE_ENABLED: "1",
};
/** Not set, they already have the right choice. */
const ANY = ["SARVAM_ANY_AGENT_ID", "SARVAM_ANY_AGENT_VERSION"];
const FINE_WITHOUT = ["SARVAM_FAKE", "LAB_ENABLED"];
/** config.ts also takes addresses on this machine, for tests. */
const ADDRESSES = ["APP_ORIGIN", "KV_REST_API_URL", "NEXT_PUBLIC_SUPABASE_URL"];

function isOnline(address: string): boolean {
  const { protocol, hostname } = new URL(address);
  return protocol === "https:" && !/(^|\.)localhost$|^127\.|^\[/.test(hostname);
}

/** Every name that going online needs, once. */
export function check(env: Env): Check[] {
  // With the right choices in place, the readers ask for everything that those need.
  // The app may also be open to everybody.
  const choices = env.INVITE_REQUIRED?.trim() === "0" ? { ...CHOICES, INVITE_REQUIRED: "0" } : CHOICES;
  const online = { ...env, ...choices };
  const checks: Check[] = [];
  const readers = [
    () => readConfig(online, checks), () => readPushConfig(online, checks), () => readFcmConfig(online, checks), () => readVoiceConfig(online, "pre", checks),
    () => readVoiceConfig(online, "post", checks), () => readVoiceHookSecret(online, checks),
    // The live talk at any time is a choice. With one of its names there, both are needed.
    () => (ANY.some((name) => env[name]?.trim()) ? readVoiceConfig(online, "any", checks) : checks.push(...ANY.map((name): Check => ({ name, state: "default" })))),
  ];
  for (const read of readers) {
    try {
      read();
    } catch (error) {
      if (!(error instanceof ConfigError)) throw error;   // the problems are in the list
    }
  }
  const valueOf = (name: string) => env[name]?.trim() || undefined;
  const byName = new Map(checks.map((item) => [item.name, item]));
  return [...byName.values()].map((item): Check => {
    const { name, state } = item;
    const value = valueOf(name);
    const choice = choices[name];
    if (choice !== undefined) {
      if (value === choice) return { name, state: "set" };
      if (value !== undefined) return { name, state: "malformed", rule: `must be ${choice} online` };
      return FINE_WITHOUT.includes(name) ? { name, state: "default" } : { name, state: "missing", rule: `must be ${choice} online` };
    }
    if (state === "set" && ADDRESSES.includes(name) && !isOnline(value!)) return { name, state: "malformed", rule: "must be an https address that others can reach" };
    return item;
  });
}

const WORDS: Record<Check["state"], string> = { set: "set", default: "not set, the default is fine", missing: "MISSING", malformed: "MALFORMED" };

/** Gives the exit code: 1 when something is missing or malformed. */
export async function main(env: Env, print: (line: string) => void = console.log): Promise<number> {
  const checks = check(env);
  for (const { name, state, rule } of checks) print(`${name.padEnd(38)}${WORDS[state]}${rule ? `: ${rule}` : ""}`);
  print("Look yourself: the Supabase vault needs the two secrets app_url and cron_secret, or no call rings by itself.");
  const wrong = checks.filter(({ state }) => state === "missing" || state === "malformed");
  print(wrong.length === 0 ? "All settings are there." : `Not ready: ${wrong.length} of ${checks.length} settings need a change.`);
  return wrong.length === 0 ? 0 : 1;
}
