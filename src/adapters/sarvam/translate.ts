import { z } from "zod";
import { DomainError } from "@/domain/errors";

const TIMEOUT_MS = 20_000;
const Reply = z.object({ translated_text: z.string() });

/** Asks sarvam-translate:v1 once. For our own fixed texts, from a script: nothing in the app calls it. */
export const sarvamTranslate = (apiKey: string) => async (text: string, language: string): Promise<string> => {
  let status: number | string;
  try {
    const response = await fetch("https://api.sarvam.ai/translate", {
      method: "POST",
      headers: { "api-subscription-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        input: text, source_language_code: "en-IN", target_language_code: `${language}-IN`, model: "sarvam-translate:v1", mode: "formal", numerals_format: "international",
      }),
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
