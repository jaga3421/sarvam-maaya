import { z } from "zod";
import { DOCUMENT_PAGES, DOCUMENT_SCHEMAS, type DocumentType } from "@/domain/documents";
import { DomainError, type ErrorCode } from "@/domain/errors";
import type { DocumentReader } from "@/ports/documents";

const ADDRESS = "https://api.sarvam.ai/doc-ai/v1/job";
const START_MS = 20_000;
const READ_MS = 10_000;
const MOST_WAIT_SECONDS = 2;
const MOST_REPLY = 1_000_000;

/** Never the name that the file has on the person's phone. */
const NAMES: Record<DocumentType, string> = { "image/jpeg": "page.jpg", "image/png": "page.png", "application/pdf": "page.pdf" };

const JobId = z.string().regex(/^[\w-]{1,100}$/);
const Started = z.object({ job_id: JobId });
const Status = z.object({
  status: z.enum(["pending", "running", "completed", "partially_completed", "failed", "rejected"]),
  usage: z.object({ pages_total: z.number() }).nullish().catch(null),
});
const Results = z.object({ result: z.record(z.string(), z.unknown()), annotations: z.unknown(), usage: Status.shape.usage });

/** Only what went wrong. Never the page, its text, the reply, the job or the key. */
function refuse(status: number | string, code: ErrorCode = "UPSTREAM"): never {
  console.error(JSON.stringify({ upstream: "documents", status: status === 401 || status === 402 || status === 403 ? "credit or key" : status }));
  throw new DomainError(code);
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** How sure the service is of each value, and on which page it was. The reply has more, and it stays here. */
function trim(note: unknown): unknown {
  if (Array.isArray(note)) return note.map(trim);
  if (typeof note !== "object" || note === null) return null;
  const { confidence, sources } = note as Record<string, unknown>;
  if (typeof confidence !== "number") return Object.fromEntries(Object.entries(note).map(([name, value]) => [name, trim(value)]));
  const pages = Array.isArray(sources) ? sources.map((source: { page_num?: unknown } | null) => ({ page_num: Number(source?.page_num) || 0 })) : [];
  return { confidence, sources: pages };
}

interface Reply { status: number; after: number; body: string }

export function sarvamDocuments(apiKey: string): DocumentReader {
  /** Tried once more only when the service is busy. The time is for both together. */
  async function ask(path: string, limitMs: number, makeForm?: () => FormData): Promise<Reply> {
    const signal = AbortSignal.timeout(limitMs);
    const send = async (): Promise<Reply> => {
      const response = await fetch(`${ADDRESS}/${path}`, {
        method: makeForm ? "POST" : "GET", headers: { "api-subscription-key": apiKey }, body: makeForm?.(), redirect: "error", signal,
      });
      return { status: response.status, after: Number(response.headers.get("retry-after") ?? 1), body: await response.text() };
    };
    try {
      const reply = await send();
      if (reply.status !== 429 && reply.status !== 503) return reply;
      const seconds = Math.min(MOST_WAIT_SECONDS, Math.max(0, reply.after) || 1);
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      return await send();
    } catch (error) {
      return refuse(error instanceof Error ? error.name : "unknown");
    }
  }

  return {
    async start({ bytes, type }, kind, language) {
      const { status, body } = await ask("extract", START_MS, () => {
        const form = new FormData();
        form.set("file", new Blob([bytes], { type }), NAMES[type]);
        form.set("schema", JSON.stringify(DOCUMENT_SCHEMAS[kind]));
        form.set("mode", "basic");
        form.set("output_format", "json");
        form.set("model", "sarvam-vision-v1");
        form.set("language", language);
        return form;
      });
      if (status === 400 || status === 415 || status === 422) return refuse(status, "UNSUPPORTED_MEDIA");
      if (status === 413) return refuse(status, "TOO_LARGE");
      if (status < 200 || status > 299) return refuse(status);
      const started = Started.safeParse(parse(body));
      return started.success ? { jobId: started.data.job_id } : refuse("unreadable reply");
    },

    async read(jobId) {
      const path = encodeURIComponent(JobId.parse(jobId));
      const reply = await ask(`${path}/status`, READ_MS);
      if (reply.status !== 200) return refuse(reply.status);
      const job = Status.safeParse(parse(reply.body));
      if (!job.success) return refuse("unreadable reply");
      const { status, usage } = job.data;
      if (status === "pending" || status === "running") return { state: "reading" };
      if (usage && usage.pages_total > DOCUMENT_PAGES) return { state: "failed", reason: "too_long" };
      // Half a plan is worse than none.
      if (status !== "completed") return { state: "failed", reason: "unreadable" };

      const results = await ask(`${path}/results`, READ_MS);
      if (results.status === 409) return { state: "reading" };
      if (results.status !== 200) return refuse(results.status);
      const page = Results.safeParse(results.body.length > MOST_REPLY ? null : parse(results.body));
      if (!page.success) return { state: "failed", reason: "unreadable" };
      if (page.data.usage && page.data.usage.pages_total > DOCUMENT_PAGES) return { state: "failed", reason: "too_long" };
      return { state: "done", result: page.data.result, annotations: trim(page.data.annotations) };
    },
  };
}
