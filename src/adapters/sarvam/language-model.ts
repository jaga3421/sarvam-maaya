import { z } from "zod";
import { DomainError } from "@/domain/errors";
import type { LanguageModel, Question } from "@/ports/language-model";

const ADDRESS = "https://api.sarvam.ai/v2/chat/completions";
/**
 * `sarvam-105b-conversations` runs on the same weights by Sarvam's docs, never thinks, and answers in about a second. Without
 * a shape `sarvam-105b` always thinks first, whatever is asked for, and with one it left most of several texts empty.
 */
const MODEL = { fast: "sarvam-105b", loose: "sarvam-105b-conversations", careful: "sarvam-105b" };
const MOST_WAIT_SECONDS = 2;
const MOST_REPLY = 200_000;
/** With too few, a reply that is thought about is cut off in the middle. */
const MOST_TOKENS = { fast: 1_500, loose: 1_500, careful: 8_000 };

const Reply = z.object({ choices: z.tuple([z.object({ finish_reason: z.string().nullish(), message: z.object({ content: z.string() }) })], z.unknown()) });

/** Only what went wrong. Never the rules, the input, the reply or the key. */
function refuse(job: string, status: number | string): never {
  console.error(JSON.stringify({ upstream: "language-model", job, status }));
  throw new DomainError("UPSTREAM");
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** The JSON in a reply that nothing holds to its shape: also with words around it, other quote marks or a comma too many. */
function parseLoose(text: string): unknown {
  const inner = /[[{][\s\S]*[\]}]/.exec(text)?.[0] ?? "";
  const tidy = inner.replace(/,(\s*[\]}])/g, "$1");
  const whole = parse(inner) ?? parse(tidy) ?? parse(tidy.replace(/[\u201c\u201d\u201e]/g, '"'));
  if (whole !== null) return whole;
  // One broken part must not lose the others. Each is read alone.
  const parts = [...tidy.replace(/[\u201c\u201d\u201e]/g, '"').matchAll(/"(\w+)"\s*:\s*(\{[^{}]*\})/g)]
    .flatMap(([, name, part]) => { const value = parse(part!); return value === null ? [] : [[name!, value] as const]; });
  return parts.length > 0 ? Object.fromEntries(parts) : null;
}

/** For replies without a transform, which has no shape that can be written down. */
function shapeOf(reply: z.ZodType) {
  const { $schema: _, ...schema } = z.toJSONSchema(reply);
  return { response_format: { type: "json_schema", json_schema: { name: "reply", strict: true, schema } } };
}

/**
 * With a shape in the request the model answers at once, so a careful answer gets its shape from the rules alone. A loose one
 * does too.
 */
const bodyOf = <T>({ rules, input, reply, effort, freedom = 0 }: Question<T>) => ({
  model: MODEL[effort], temperature: freedom, max_tokens: MOST_TOKENS[effort],
  messages: [{ role: "system", content: rules }, { role: "user", content: input }],
  ...(effort === "fast" && shapeOf(reply)), ...(effort === "careful" && { reasoning_effort: "low" }),
});

/** Asks sarvam-105b. Tried once more only when the service is busy, and never past the time limit. */
export const sarvamLanguageModel = (apiKey: string): LanguageModel => ({
  async ask(question) {
    const { job, reply, waitMs } = question;
    const signal = AbortSignal.timeout(waitMs);
    const endsAt = performance.now() + waitMs;
    const body = JSON.stringify(bodyOf(question));
    const send = async () => {
      const response = await fetch(ADDRESS, {
        method: "POST", headers: { "api-subscription-key": apiKey, "Content-Type": "application/json" }, body, redirect: "error", signal,
      });
      return { status: response.status, after: Number(response.headers.get("retry-after") ?? 1), text: await response.text() };
    };

    let answer;
    try {
      answer = await send();
      const pauseMs = Math.min(MOST_WAIT_SECONDS, Math.max(0, answer.after) || 1) * 1000;
      if ((answer.status === 429 || answer.status === 503) && performance.now() + pauseMs < endsAt) {
        await new Promise((resolve) => setTimeout(resolve, pauseMs));
        answer = await send();
      }
    } catch (error) {
      return refuse(job, error instanceof Error ? error.name : "unknown");
    }
    if (answer.status !== 200) return refuse(job, answer.status);
    const outer = Reply.safeParse(answer.text.length > MOST_REPLY ? null : parse(answer.text));
    if (!outer.success) return refuse(job, "unreadable reply");
    const { finish_reason: reason, message } = outer.data.choices[0];
    if (reason === "length") return refuse(job, "cut off");
    const plain = message.content.replace(/^\s*```[a-z]*\s*/i, "").replace(/\s*```\s*$/, "");
    const inner = reply.safeParse(question.effort === "loose" ? parseLoose(plain) : parse(plain));
    return inner.success ? inner.data : refuse(job, "wrong shape");
  },
});
