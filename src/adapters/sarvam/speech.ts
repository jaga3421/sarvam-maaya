import { z } from "zod";
import { DomainError } from "@/domain/errors";
import type { Speech } from "@/ports/speech";
import { VOICES } from "./voices";

const TIMEOUT_MS = 10_000;
const Reply = z.object({ audios: z.tuple([z.base64().min(1)], z.unknown()) });

/** Only what went wrong. Never the text, the reply or the key. */
function refuse(status: number | string): never {
  console.error(JSON.stringify({ upstream: "speech", status }));
  throw new DomainError("UPSTREAM");
}

/** Text to speech, tried once. Without an answer the page shows the words instead. */
export const sarvamSpeech = (apiKey: string): Speech => ({
  async speak({ text, lang }) {
    let status: number;
    let body: unknown;
    try {
      const response = await fetch("https://api.sarvam.ai/text-to-speech", {
        method: "POST",
        headers: { "api-subscription-key": apiKey, "Content-Type": "application/json" },
        // Without a model name, an older one speaks.
        body: JSON.stringify({
          text, language_code: lang === "or-IN" ? "od-IN" : lang, model: "bulbul:v4-flash", speaker: VOICES[lang], output_audio_codec: "mp3", enable_preprocessing: true,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      body = response.ok ? await response.json() : null;
    } catch (error) {
      return refuse(error instanceof Error ? error.name : "unknown");
    }
    const reply = Reply.safeParse(body);
    return reply.success ? new Uint8Array(Buffer.from(reply.data.audios[0], "base64")) : refuse(status);
  },
});
