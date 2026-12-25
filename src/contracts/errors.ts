import type { ErrorCode } from "@/domain/errors";

/** Every refusal from the API has this body. The messages live on the server only. */
export interface ErrorBody {
  error: { code: ErrorCode; message: string; retryable: boolean; details?: Record<string, unknown> };
}
