import { fakeVoiceLinks } from "@/adapters/sarvam/fake";
import { sarvamVoiceLinks } from "@/adapters/sarvam/voice-link";
import type { VoiceLinks } from "@/ports/voice";
import { getConfig } from "./config";

/** The fake when there is no key to use. */
export function getVoiceLinks(): VoiceLinks {
  const { sarvamApiKey } = getConfig();
  return sarvamApiKey === null ? fakeVoiceLinks : sarvamVoiceLinks(sarvamApiKey);
}
