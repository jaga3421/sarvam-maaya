import type { ErrorBody } from "@/contracts/errors";
import type { InviteRequest } from "@/contracts/invite";
import type { ErrorCode } from "@/domain/errors";

// Pages call the API only through this file.

export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    /** 0 when no answer came back. */
    readonly status: number,
    readonly code: ErrorCode | "NETWORK",
    message: string,
    readonly retryable: boolean,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const GET_TRIES = 3;

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const tries = method === "GET" ? GET_TRIES : 1;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(`/api/v1${path}`, {
        method,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      if (attempt === tries) throw new ApiError(0, "NETWORK", "We could not connect. Check your internet and try again.", true);
      await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
    }
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await send(method, path, body);
  if (response.ok) return (response.status === 204 ? undefined : await response.json()) as T;

  const reply = (await response.json().catch(() => null)) as Partial<ErrorBody> | null;
  if (reply?.error?.code === "NOT_SIGNED_IN") window.location.assign("/login");
  const { code = "INTERNAL", message = "Something went wrong on our side.", retryable = true, details } = reply?.error ?? {};
  throw new ApiError(response.status, code, message, retryable, details);
}

export const api = {
  sendInvite: (body: InviteRequest) => request<void>("POST", "/invite", body),
};
