import type { z } from "zod";
import type { ErrorBody } from "@/contracts/errors";
import { DomainError, type ErrorCode } from "@/domain/errors";
import type { Actor } from "@/ports/store";
import { ConfigError, getConfig } from "./config";
import { getActor, ownerOf } from "./session";

const ERRORS: Record<ErrorCode, [status: number, message: string, retryable?: true]> = {
  INVALID_INPUT: [400, "Something in the form is not right."],
  NOT_SIGNED_IN: [401, "Please sign in again."],
  OTHER_PERSON: [403, "Somebody else is signed in on this device now. Nothing was saved."],
  INVITE_WRONG: [403, "That code did not work."],
  FORBIDDEN: [403, "You cannot do that."],
  CONSENT_NEEDED: [403, "Turn on calls from Maaya first."],
  NOT_FOUND: [404, "We could not find that."],
  PROFILE_NEEDED: [409, "Finish setting up first."],
  RESTING: [409, "You are resting now. Choose a time after the rest."],
  WORKOUT_CLOSED: [409, "This workout is already closed."],
  CALL_CLOSED: [409, "This call has ended."],
  CALL_BUSY: [409, "A call is already in progress."],
  CONFLICT: [409, "Someone changed this at the same time. Try again.", true],
  TOO_LARGE: [413, "This is too big to save."],
  UNSUPPORTED_MEDIA: [415, "We cannot read that kind of audio."],
  TIME_PAST: [422, "That time has already passed."],
  TIME_RANGE: [422, "Choose a time between 5 minutes and 18 hours from now."],
  RATE_LIMITED: [429, "Too many tries. Try again in a few minutes.", true],
  UPSTREAM: [502, "Maaya's voice service did not answer.", true],
  INTERNAL: [500, "Something went wrong on our side.", true],
};

/** For a limit of a day. Trying again soon would not help, so no page offers it. */
const TOMORROW = "Too many tries. Try again tomorrow.";

const JSON_BYTES = 100_000;

type Params = Record<string, string | string[] | undefined>;

interface Options<Body, Signed extends boolean> {
  /** The route pattern for the log, such as /api/v1/calls/{id}. Never the address itself. */
  name: string;
  /** Whether a session is needed. */
  signedIn: Signed;
  /** The schema of the JSON body. Without one, the body is left unread for the handler. */
  body?: z.ZodType<Body>;
  /** What a refusal means here, where the usual message would mislead. */
  messages?: Partial<Record<ErrorCode, string>>;
}

interface Input<Body, Signed extends boolean> {
  request: Request;
  params: Params;
  body: Body;
  actor: Signed extends true ? Actor & { kind: "user" } : null;
}

export const json = (data: unknown, status = 200): Response => Response.json(data, { status });
export const empty = (): Response => new Response(null, { status: 204 });

/**
 * Every route handler goes through this. In order: origin, session, body size, schema, handler, error mapping, one log line.
 * Handlers throw DomainError for a known refusal.
 */
export function route<Body = undefined, Signed extends boolean = boolean>(
  options: Options<Body, Signed>,
  handler: (input: Input<Body, Signed>) => Promise<Response>,
) {
  return async (request: Request, context: { params: Promise<Params> }): Promise<Response> => {
    const startedAt = performance.now();
    let actor: Input<Body, true>["actor"] | null = null;
    let problem: Problem | undefined;
    let response: Response;
    try {
      checkOrigin(request);
      if (options.signedIn) {
        const signedIn = await getActor(request);
        actor = signedIn;
        checkPerson(request, signedIn);
      }
      const body = options.body ? parseBody(await readBody(request, JSON_BYTES), options.body) : undefined;
      response = await handler({
        request,
        params: await context.params,
        body: body as Body,
        actor: actor as Input<Body, Signed>["actor"],
      });
    } catch (error) {
      problem = describe(error);
      response = errorResponse(problem.code, error instanceof DomainError ? error.details : undefined, options.messages);
    }
    if (!response.headers.has("Cache-Control")) response.headers.set("Cache-Control", "no-store");

    // Only these fields. Never a body, query, header, token or fact.
    const line = {
      method: request.method,
      route: options.name,
      status: response.status,
      ms: Math.round(performance.now() - startedAt),
      user: actor?.userId.slice(0, 8),
      ...problem,
    };
    console[response.status >= 500 ? "error" : "info"](JSON.stringify(line));
    return response;
  };
}

function errorResponse(code: ErrorCode, details?: Record<string, unknown>, messages: Partial<Record<ErrorCode, string>> = {}): Response {
  const [status, message, retryable = false] = ERRORS[code];
  const isForToday = code === "RATE_LIMITED" && details?.window === "day";
  const text = messages[code] ?? (isForToday ? TOMORROW : message);
  return json({ error: { code, message: text, retryable: retryable && !isForToday, details } } satisfies ErrorBody, status);
}

interface Problem {
  code: ErrorCode;
  /** For our own faults: what kind and where. The message is left out, because it may hold data. */
  cause?: string;
  at?: string;
}

/** What may be logged about an error. */
export function describe(error: unknown): Problem {
  if (error instanceof DomainError) return { code: error.code };
  // This one names variables and never holds a value.
  if (error instanceof ConfigError) return { code: "INTERNAL", cause: error.message };
  if (!(error instanceof Error)) return { code: "INTERNAL", cause: typeof error };
  return { code: "INTERNAL", cause: error.name, at: error.stack?.match(/^ +at .*$/m)?.[0].trim() };
}

/** Stops another site from making a visitor's browser change something here. */
function checkOrigin(request: Request): void {
  const { pathname, host, protocol } = new URL(request.url);
  if (!pathname.startsWith("/api/v1/") || ["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  const origin = request.headers.get("origin");
  const scheme = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? protocol.slice(0, -1);
  const own = `${scheme}://${request.headers.get("host") ?? host}`;
  if (origin === null || (origin !== own && origin !== getConfig().appOrigin)) throw new DomainError("FORBIDDEN");
}

/**
 * Refuses a page that is about somebody else: another tab of the same browser can have changed the person meanwhile.
 * A page from before these marks sends none, and goes on as before.
 */
export function checkPerson(request: Request, actor: Actor): void {
  const owner = request.headers.get("x-maaya-owner");
  if (owner !== null && owner !== ownerOf(actor)) throw new DomainError("OTHER_PERSON");
}

/** Reads at most `limit` bytes, whatever the request says about its length. */
export async function readBody(request: Request, limit: number): Promise<Buffer> {
  if (Number(request.headers.get("content-length") ?? 0) > limit) throw new DomainError("TOO_LARGE");
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > limit) throw new DomainError("TOO_LARGE");
      chunks.push(chunk);
    }
  }
  return Buffer.concat(chunks);
}

function parseBody<Body>(bytes: Buffer, schema: z.ZodType<Body>): Body {
  let data: unknown;
  try {
    data = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new DomainError("INVALID_INPUT", { fields: [] });
  }
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const fields = result.error.issues.flatMap((issue) => {
    const path = issue.path.join(".");
    // An unknown name is the sender's own text, so only its place is given back.
    return path ? [path] : [];
  });
  throw new DomainError("INVALID_INPUT", { fields: [...new Set(fields)] });
}
