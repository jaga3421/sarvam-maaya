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

/**
 * Whom the page in this tab is about, as the server's mark. Kept in memory, because other tabs change what the browser
 * stores. Null before somebody is signed in.
 */
let person: string | null = null;
/** Only for work that belongs to no page, at its first step. Everything else has the person of its page: see useApi. */
export const currentPerson = (): string | null => person;
let isOther = false;
const listeners = new Set<() => void>();

function setOther(next: boolean): void {
  if (next === isOther) return;
  isOther = next;
  listeners.forEach((tell) => tell());
}

/** Each page of a signed-in person sets it before its first request. Returns the way to take it back. */
export function setPerson(owner: string | null): () => void {
  person = owner;
  setOther(false);
  return () => {
    person = null;
    setOther(false);
  };
}

/** Whether the server has refused this page because somebody else is signed in now. */
export const isOtherPerson = (): boolean => isOther;
export function onOtherPerson(tell: () => void): () => void {
  listeners.add(tell);
  return () => void listeners.delete(tell);
}

/** The one place that names the person of a request. The server refuses it when somebody else is signed in. */
export const personHeader = (owner: string | null): Record<string, string> => (owner ? { "X-Maaya-Owner": owner } : {});

/** Stops with the first of the two. iPhones before iOS 17.4 have no `AbortSignal.any`. */
function either(one: AbortSignal, other: AbortSignal): AbortSignal {
  if ("any" in AbortSignal) return AbortSignal.any([one, other]);
  const both = new AbortController();
  for (const signal of [one, other]) {
    if (signal.aborted) both.abort(signal.reason);
    else signal.addEventListener("abort", () => both.abort(signal.reason), { once: true, signal: both.signal });
  }
  return both.signal;
}

interface Reply { ok: boolean; status: number; text: string }

/** The time limit covers the whole answer, so a body that stops halfway ends too. */
async function send(method: string, path: string, body: unknown, owner: string | null, { limitMs = TIME_LIMIT_MS, keepalive = false, signal }: Options): Promise<Reply> {
  const tries = method === "GET" ? GET_TRIES : 1;
  for (let attempt = 1; ; attempt++) {
    const limit = AbortSignal.timeout(limitMs);
    try {
      const response = await fetch(`/api/v1${path}`, {
        method,
        headers: { ...(body !== undefined && { "Content-Type": body instanceof Blob ? body.type : "application/json" }), ...personHeader(owner) },
        body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
        keepalive,
        signal: signal ? either(signal, limit) : limit,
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
  /** Gives up on the answer. */
  signal?: AbortSignal;
}

/**
 * Requests for one person, or for nobody yet. Whoever asks has to say for whom before the first one, and never whoever
 * is on the page when a later one goes out: a change of the person between two steps must not move the second.
 */
export const requestFor = (owner: string | null) => async <T>(method: string, path: string, body?: unknown, options: Options = {}): Promise<T> => {
  const { ok, status, text } = await send(method, path, body, owner, options);
  const reply = parse(text);
  if (ok && (reply !== null || status === 204)) return (status === 204 ? undefined : reply) as T;

  const error = (reply as Partial<ErrorBody> | null)?.error;
  if (error?.code === "NOT_SIGNED_IN" && !options.staysHere) openSignIn();
  // What is still sent for a person before does not concern the page of the next one.
  if (error?.code === "OTHER_PERSON" && owner === person) setOther(true);
  const { code = "INTERNAL", message = "Something went wrong on our side.", retryable = true, details } = error ?? {};
  throw new ApiError(status, code, message, retryable, details);
};
