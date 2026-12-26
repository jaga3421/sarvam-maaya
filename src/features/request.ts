import type { ErrorBody } from "@/contracts/errors";
import type { ErrorCode } from "@/domain/errors";
import { openSignIn } from "./sign-in-page";

// The shared part of the API clients: api.ts for signed-in pages, and login/api.ts.

export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    /** 0 when no answer came back. */
    readonly status: number,
    readonly code: ErrorCode | "NETWORK" | "TIMEOUT",
    message: string,
    readonly retryable: boolean,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const GET_TRIES = 3;
const TIME_LIMIT_MS = 15_000;

interface Reply { ok: boolean; status: number; text: string }

/** The time limit covers the whole answer, so a body that stops halfway ends too. */
async function send(method: string, path: string, body: unknown, { limitMs = TIME_LIMIT_MS, keepalive = false, owner, signal }: Options): Promise<Reply> {
  const tries = method === "GET" ? GET_TRIES : 1;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`/api/v1${path}`, {
        method,
        headers: { ...(body !== undefined && { "Content-Type": body instanceof Blob ? body.type : "application/json" }), ...(owner && { "X-Maaya-Owner": owner }) },
        body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
        keepalive,
        // Older iPhones cannot join two signals. There the answer still comes, and whoever gave up ignores it.
        signal: signal && "any" in AbortSignal ? AbortSignal.any([signal, AbortSignal.timeout(limitMs)]) : AbortSignal.timeout(limitMs),
      });
      return { ok: response.ok, status: response.status, text: await response.text() };
    } catch (reason) {
      // Not tried again by itself: the person has waited long enough to be told.
      if (reason instanceof DOMException && reason.name === "TimeoutError") {
        throw new ApiError(0, "TIMEOUT", "This is taking too long. Check your internet and try again.", true);
      }
      if (attempt === tries) throw new ApiError(0, "NETWORK", "We could not connect. Check your internet and try again.", true);
      await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
    }
  }
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

interface Options {
  /** How long to wait for the answer. An audio upload needs longer than the usual 15 seconds. */
  limitMs?: number;
  /** For work in the background: without a session it fails quietly and does not open the sign-in page. */
  staysHere?: boolean;
  /** The browser still sends it when the page closes. */
  keepalive?: boolean;
  /** Whom it is about, as the server's mark. The server refuses it when somebody else is signed in. */
  owner?: string;
  /** Gives up on the answer. */
  signal?: AbortSignal;
}

export async function request<T>(
  method: string, path: string, body?: unknown, options: Options = {},
): Promise<T> {
  const { ok, status, text } = await send(method, path, body, options);
  const reply = parse(text);
  if (ok && (reply !== null || status === 204)) return (status === 204 ? undefined : reply) as T;

  const error = (reply as Partial<ErrorBody> | null)?.error;
  if (error?.code === "NOT_SIGNED_IN" && !options.staysHere) openSignIn();
  const { code = "INTERNAL", message = "Something went wrong on our side.", retryable = true, details } = error ?? {};
  throw new ApiError(status, code, message, retryable, details);
}
