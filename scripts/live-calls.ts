import { chromium } from "@playwright/test";
import { sarvamSpeech } from "@/adapters/sarvam/speech";
import { talk, type Talk, type TalkResult } from "./live-talk";

// `pnpm voice:calls <address> <call>`: real live calls with invented sentences. They use up voice minutes, so only a
// person starts this, one call at a time, and never a test or another script.

type Env = Record<string, string | undefined>;
interface Said { text: string; lang: string }

export const CALLS: Record<string, Omit<Talk, "sentences"> & { about: string; sentences: Said[] }> = {
  later: {
    about: "English: another time", language: { code: "en", mix: false }, expects: "one hour later",
    sentences: [{ text: "Can we start one hour later?", lang: "en-IN" }, { text: "Yes, please.", lang: "en-IN" }],
  },
  pain: {
    about: "English: pain", language: { code: "en", mix: false }, expects: "knee",
    sentences: [
      { text: "Wait, my knee hurts since yesterday.", lang: "en-IN" },
      { text: "Only the knee. No chest pain, I am not dizzy, and I can breathe well.", lang: "en-IN" },
    ],
  },
  tamil: {
    about: "Tamil mixed with English: another time", language: { code: "ta", mix: true }, expects: "one hour later",
    sentences: [{ text: "இன்னைக்கு workout ஒரு மணி நேரம் later start பண்ணலாமா?", lang: "ta-IN" }, { text: "ஆமா, okay.", lang: "ta-IN" }],
  },
};

const USAGE = [
  "Usage: pnpm voice:calls <address> <call>",
  "  <address>  where the app is online, such as https://maaya.example",
  ...Object.entries(CALLS).map(([name, { about }]) => `  ${name.padEnd(9)}  ${about}`),
  "Each call uses up to 3 voice minutes. The settings are in agents/pre-workout/settings.md.",
];

/** The origin, or why it cannot be used. The voice service has to reach it from outside. */
export function readAddress(given: string | undefined): { origin: string } | { problem: string } {
  if (!given) return { problem: "No address was given, so no call was made." };
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    return { problem: "This is not an address. It must begin with https://" };
  }
  if (url.protocol !== "https:" || url.username || url.password) return { problem: "The address must begin with https://" };
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(url.hostname) || /(^|\.)(localhost|local|test|internal)$/i.test(url.hostname)) {
    return { problem: "The voice service cannot reach this address from outside, so nothing could be saved." };
  }
  return { origin: url.origin };
}

async function inBrowser(origin: string, inviteCode: string, call: Talk): Promise<TalkResult> {
  const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
  try {
    return await talk(await browser.newPage(), origin, inviteCode, call);
  } finally {
    await browser.close();
  }
}

/** Prints the invented conversation and never a key, a code, a link or an ID. Gives the exit code. */
export async function main(env: Env, print: (line: string) => void = console.log, args: string[] = [], run = inBrowser): Promise<number> {
  const stop = (...lines: string[]) => {
    lines.forEach((line) => print(line));
    return 1;
  };
  const address = readAddress(args[0]);
  if ("problem" in address) return stop(address.problem, ...USAGE);
  const call = Object.hasOwn(CALLS, args[1] ?? "") ? CALLS[args[1]!]! : null;
  if (!call || args.length > 2) return stop("Name one call.", ...USAGE);
  const key = env.SARVAM_API_KEY?.trim() || env.sarvam_key?.trim();
  if (!key) return stop("SARVAM_API_KEY is missing. It makes the sound of the sentences.");

  let sentences: Talk["sentences"];
  try {
    // Before the call, so that nobody waits on the line for it.
    sentences = await Promise.all(call.sentences.map(async ({ text, lang }) =>
      ({ text, sound: Buffer.from(await sarvamSpeech(key).speak({ text, lang })).toString("base64") })));
  } catch {
    return stop("The sentences could not be spoken, so no call was made.");
  }

  print(`${call.about}. Calling.`);
  let result: TalkResult;
  try {
    // The code of the online app can be another one than the local one.
    result = await run(address.origin, env.VOICE_CALLS_INVITE?.trim() || env.INVITE_CODE?.trim() || "", { language: call.language, expects: call.expects, sentences });
  } catch (error) {
    // Only the first line: the browser adds whole pages below it.
    return stop(`FAIL: ${error instanceof Error ? error.message.split("\n")[0] : "unknown"}`);
  }
  for (const { at, who, text } of result.lines) print(`${at.toFixed(1).padStart(6)} s  ${who.padEnd(5)}  ${text}`);
  if (result.notLive) return stop(`NOT LIVE: ${result.notLive}.`);
  print(result.passed ? `pass: ${call.expects}, saved ${result.savedAfter} s after the last sentence` : `FAIL: the app did not get "${call.expects}"`);
  print("Read the coach's first answer above: it must be about what was said, not the next question.");
  return result.passed ? 0 : 1;
}
