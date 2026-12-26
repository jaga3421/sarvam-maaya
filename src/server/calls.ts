import { createHmac, timingSafeEqual } from "node:crypto";
import { fakeSpeech } from "@/adapters/sarvam/fake";
import { sarvamSpeech } from "@/adapters/sarvam/speech";
import type { LineSigner } from "@/services/calls";
import { getConfig } from "./config";
import { getStores } from "./container";
import { getVoiceDeps } from "./voice";

const mac = (lang: string, speech: string): string =>
  createHmac("sha256", getConfig().sessionSecret).update(`${lang}\n${speech}`).digest("base64url");

export const lines: LineSigner = {
  sign: ({ lang, speech }) => mac(lang, speech),
  isOurs({ lang, speech, sig }) {
    const [given, expected] = [Buffer.from(sig), Buffer.from(mac(lang, speech))];
    return given.length === expected.length && timingSafeEqual(given, expected);
  },
};

/** What the services of a running call get. The fake speaks when there is no key to use. */
export function getCallDeps() {
  const { sarvamApiKey } = getConfig();
  return { ...getVoiceDeps(), lines, rate: getStores().rate, speech: sarvamApiKey === null ? fakeSpeech : sarvamSpeech(sarvamApiKey) };
}
