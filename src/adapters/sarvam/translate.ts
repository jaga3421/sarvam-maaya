import { z } from "zod";
import { DomainError } from "@/domain/errors";

const TIMEOUT_MS = 20_000;
/** Translate has its own code for Odia. Dictate and Document AI take or-IN. */
const CODES: Record<string, string> = { or: "od-IN" };
const Reply = z.object({ translated_text: z.string() });

/**
 * Asks sarvam-translate:v1 once. Only for our own fixed texts: in the app the steps of a move in the language of the
 * person, and in a script the texts that we keep. A text never changes, so Next.js keeps each reply for everybody.
 */
export const sarvamTranslate = (apiKey: string) => async (text: string, language: string): Promise<string> => {
  let status: number | string;
  try {
    const response = await fetch("https://api.sarvam.ai/translate", {
      method: "POST",
      headers: { "api-subscription-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        input: text, source_language_code: "en-IN", target_language_code: CODES[language] ?? `${language}-IN`, model: "sarvam-translate:v1", mode: "formal", numerals_format: "international",
      }),
      cache: "force-cache",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    const reply = Reply.safeParse(response.ok ? await response.json() : null);
    if (reply.success) return reply.data.translated_text;
  } catch (error) {
    status = error instanceof Error ? error.name : "unknown";
  }
  console.error(JSON.stringify({ upstream: "translate", status }));
  throw new DomainError("UPSTREAM");
};
