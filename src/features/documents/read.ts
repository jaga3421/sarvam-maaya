import type { DocumentDraft, DocumentKind, DocumentReply } from "@/contracts/documents";
import { type Api, ApiError } from "../api";

const GIVE_UP_MS = 60_000;
/** A phone can lose its connection for a moment while the page is already being read. */
const MOST_MISSES = 3;

export type Outcome =
  | { state: "done"; draft: DocumentDraft }
  | { state: "nothing"; problem: "unreadable" | "empty" | "too_long" | "late" };

const wait = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    // Where a request cannot be ended, its answer still comes.
    signal.throwIfAborted();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason as Error);
    }, { once: true });
  });

/** Sends the page and asks until there is an answer. The ticket is only here, so it is gone when `signal` ends this. */
export async function readPage(api: Api, kind: DocumentKind, page: Blob, signal: AbortSignal): Promise<Outcome> {
  const { ticket, waitMs } = await api.sendPage(kind, page, signal);
  const startedAt = Date.now();
  let [pause, misses] = [waitMs, 0];
  while (Date.now() - startedAt + pause <= GIVE_UP_MS) {
    await wait(pause, signal);
    let reply: DocumentReply;
    try {
      reply = await api.readPage(ticket, signal);
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof ApiError) || !error.retryable || ++misses >= MOST_MISSES) throw error;
      continue;
    }
    if (reply.state !== "reading") return reply;
    [pause, misses] = [reply.waitMs, 0];
  }
  return { state: "nothing", problem: "late" };
}
