import { z } from "zod";
import { DomainError, type ErrorCode } from "@/domain/errors";
import type { NoteType } from "@/domain/voice-note";
import type { Dictate } from "@/ports/dictate";

// No slash at the end: with one, the service sends the request on to an address without encryption.
const ADDRESS = "https://api.sarvam.ai/v2/dictate";
const TIMEOUT_MS = 15_000;
const MOST_WAIT_SECONDS = 2;
const MOST_REPLY = 200_000;

const NAMES: Record<NoteType, string> = {
  "audio/webm": "note.webm", "audio/mp4": "note.m4a", "audio/ogg": "note.ogg", "audio/mpeg": "note.mp3", "audio/wav": "note.wav",
};

const reason = z.string().nullish().transform((value) => value ?? null);
const Reply = z.object({
  transcript: z.string(), text: z.string(), degraded: reason,
  corrections: z.array(z.object({ heard: z.string(), wrote: z.string() })).catch([]),
  output: z.object({ text: reason, degraded: reason }).nullish().transform((value) => value ?? null),
});
const Refusal = z.object({ error: z.object({ code: z.string() }) });

/** Only what went wrong. Never the recording, the words, the reply or the key. */
function refuse(status: number | string, code: ErrorCode = "UPSTREAM"): never {
  console.error(JSON.stringify({ upstream: "dictate", status: status === 403 ? "key rejected" : status }));
  throw new DomainError(code);
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** Speech to a draft of text. Tried once more only when the service is busy. All of it together takes 15 seconds at most. */
export const sarvamDictate = (apiKey: string): Dictate => ({
  async listen({ audio, type, language, vocabulary, rules }) {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const send = async () => {
      const form = new FormData();
      form.set("file", new Blob([audio], { type }), NAMES[type]);
      form.set("model", "dictate-v1-2026-11-05");
      form.set("language_code", language);
      form.set("mode", "codemix");
      form.set("vocabulary", JSON.stringify(vocabulary.map((word) => ({ word }))));
      form.set("output_rules", rules);
      const response = await fetch(ADDRESS, { method: "POST", headers: { "api-subscription-key": apiKey }, body: form, redirect: "error", signal });
      return { status: response.status, after: Number(response.headers.get("retry-after") ?? 1), body: await response.text() };
    };
    /** "service_unavailable" means that this address is not served at all, so waiting does not help. */
    const isBusy = ({ status, body }: { status: number; body: string }) =>
      status === 429 || (status === 503 && Refusal.safeParse(parse(body)).data?.error.code !== "service_unavailable");

    let reply;
    try {
      reply = await send();
      if (isBusy(reply)) {
        const seconds = Math.min(MOST_WAIT_SECONDS, Math.max(0, reply.after) || 1);
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        reply = await send();
      }
    } catch (error) {
      return refuse(error instanceof Error ? error.name : "unknown");
    }
    const { status, body } = reply;
    if (status === 400) return refuse(status, "UNSUPPORTED_MEDIA");
    if (status === 413) return refuse(status, "TOO_LARGE");
    if (status !== 200) return refuse(status);
    const heard = Reply.safeParse(body.length > MOST_REPLY ? null : parse(body));
    return heard.success ? heard.data : refuse("unreadable reply");
  },
});
