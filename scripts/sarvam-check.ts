import { AsyncLocalStorage } from "node:async_hooks";
import { sarvamDictate } from "@/adapters/sarvam/dictate";
import { sarvamPainSense } from "@/adapters/sarvam/pain-sense";
import { sarvamSpeech } from "@/adapters/sarvam/speech";
import { sarvamVoiceLinks } from "@/adapters/sarvam/voice-link";
import { OUTPUT_RULES } from "@/domain/voice-note";
import { ConfigError, readVoiceConfig } from "@/server/config";

type Env = Record<string, string | undefined>;
interface Row { product: string; status: string; ms: number | null; result: "pass" | "FAIL" | "not set up" }
interface Case {
  product: string;
  /** Makes what the request needs. Its time does not count. */
  prepare?: () => Promise<unknown>;
  /** True when the reply is good. Null: a setting is missing. */
  run: ((ready: unknown) => Promise<boolean>) | null;
}

const TIMES = 2;
const LINE = "Hi, this is a short test. Three sets of ten squats.";

/** The adapters tell nobody the status, so it is read here on its way through. Each case sees only its own requests. */
const seen = new AsyncLocalStorage<{ status: string }>();
function watch(real: typeof fetch): typeof fetch {
  return async (input, init) => {
    const mine = seen.getStore();
    try {
      const response = await real(input, init);
      if (mine) mine.status = String(response.status);
      return response;
    } catch (error) {
      // The name alone: a message can hold the address.
      if (mine) mine.status = error instanceof Error ? error.name : "no answer";
      throw error;
    }
  };
}

function agentOf(env: Env) {
  try {
    return readVoiceConfig(env, "pre");
  } catch (error) {
    if (error instanceof ConfigError) return null;
    throw error;
  }
}

/** Our own voice, so that no person is recorded for this. */
async function hears(key: string, audio: Uint8Array): Promise<boolean> {
  const { transcript, output } = await sarvamDictate(key).listen({
    audio: new Uint8Array(audio), type: "audio/mpeg", language: "en-IN", vocabulary: ["Squat"], rules: OUTPUT_RULES,
  });
  return /squat/i.test(transcript) && !!output?.text;
}

/** Our pages may connect to this host alone, so a link to another one would fail in the browser. See src/server/policy.ts. */
const isAllowed = (link: string) => /^wss:$/.test(new URL(link).protocol) && new URL(link).hostname.endsWith(".sarvam.ai");

export function casesFor(env: Env): Case[] {
  const key = env.SARVAM_API_KEY?.trim() || env.sarvam_key?.trim();
  const voice = agentOf(env);
  const speak = () => sarvamSpeech(key!).speak({ text: LINE, lang: "en-IN" });
  return [
    { product: "Text to Speech", run: key ? async () => (await speak()).length > 1_000 : null },
    { product: "Dictate", ...(key ? { prepare: speak, run: (sound: unknown) => hears(key, sound as Uint8Array) } : { run: null }) },
    { product: "Voice agent link", run: voice?.apiKey ? async () => isAllowed((await sarvamVoiceLinks(voice.apiKey!).open(voice)).url) : null },
    { product: "Prism (pain)", run: key ? async () => (await sarvamPainSense(key).likely("Something pulled behind my leg and I had to sit down")) > 0.5 : null },
  ];
}

async function runCase({ product, prepare, run }: Case): Promise<Row> {
  if (!run) return { product, status: "-", ms: null, result: "not set up" };
  const mine = { status: "-" };
  return seen.run(mine, async () => {
    let startedAt = performance.now();
    let isGood = false;
    try {
      const ready = await prepare?.();
      mine.status = "-";
      startedAt = performance.now();
      isGood = await run(ready);
    } catch { /* The status says why. The error is not printed, because it could hold more than that. */ }
    return { product, status: mine.status, ms: Math.round(performance.now() - startedAt), result: isGood ? "pass" as const : "FAIL" as const };
  });
}

/** Prints products, statuses, times and results, and nothing of what was sent or answered. Gives the exit code. */
export async function main(env: Env, print: (line: string) => void = console.log): Promise<number> {
  const [realFetch, realError] = [globalThis.fetch, console.error];
  globalThis.fetch = watch(realFetch);
  // The adapters log one line for each failure. The table says the same.
  console.error = () => {};
  let rows: Row[];
  try {
    // Side by side, except that the second round comes after the first: some products refuse two requests at once.
    rows = (await Promise.all(casesFor(env).map(async (one) => {
      const mine: Row[] = [];
      for (let i = 0; i < (one.run ? TIMES : 1); i++) mine.push(await runCase(one));
      return mine;
    }))).flat();
  } finally {
    [globalThis.fetch, console.error] = [realFetch, realError];
  }
  print(`${"Product".padEnd(20)}${"Status".padEnd(14)}${"Time".padEnd(10)}Result`);
  for (const { product, status, ms, result } of rows) {
    print(`${product.padEnd(20)}${status.padEnd(14)}${(ms === null ? "-" : `${ms} ms`).padEnd(10)}${result}`);
  }
  const count = (result: Row["result"]) => rows.filter((row) => row.result === result).length;
  print(`${count("pass")} passed, ${count("FAIL")} failed, ${count("not set up")} not set up`);
  return count("FAIL") > 0 || count("pass") === 0 ? 1 : 0;
}
