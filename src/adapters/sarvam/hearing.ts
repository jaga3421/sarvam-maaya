import { z } from "zod";
import { DomainError, type ErrorCode } from "@/domain/errors";
import type { Hearing } from "@/ports/hearing";

/** Somebody waits for this in the middle of a move, and a late command would only surprise. */
const TIMEOUT_MS = 4_000;
const Reply = z.object({ transcript: z.string() });

/** Only what went wrong. Never the sound, the words or the key. */
function refuse(status: number | string, code: ErrorCode = "UPSTREAM"): never {
  console.error(JSON.stringify({ upstream: "speech-to-text", status: status === 403 ? "key rejected" : status }));
  throw new DomainError(code);
}

/** Asked once: whoever was not heard says it again. */
export const sarvamHearing = (apiKey: string): Hearing => ({
  async hear(audio, keyterms, language) {
    const form = new FormData();
    form.set("file", new Blob([audio], { type: "audio/wav" }), "piece.wav");
    form.set("model", "saaras:v4");
    form.set("mode", "transcribe");
    form.set("language_code", language);
    form.set("keyterms", JSON.stringify(keyterms));
    let status: number | string;
    try {
      const response = await fetch("https://api.sarvam.ai/speech-to-text", {
        method: "POST", headers: { "api-subscription-key": apiKey }, body: form, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      const reply = Reply.safeParse(response.ok ? await response.json() : null);
      if (reply.success) return reply.data.transcript;
    } catch (error) {
      status = error instanceof Error ? error.name : "unknown";
    }
    return refuse(status, status === 400 ? "UNSUPPORTED_MEDIA" : "UPSTREAM");
  },
});
