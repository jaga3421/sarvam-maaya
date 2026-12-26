export type ErrorCode =
  | 'INVALID_INPUT' | 'NOT_SIGNED_IN' | 'OTHER_PERSON' | 'INVITE_WRONG' | 'FORBIDDEN' | 'CONSENT_NEEDED' | 'NOT_FOUND'
  | 'PROFILE_NEEDED' | 'RESTING' | 'WORKOUT_CLOSED' | 'CALL_CLOSED' | 'CALL_BUSY' | 'CONFLICT' | 'TOO_LARGE'
  | 'UNSUPPORTED_MEDIA' | 'TIME_PAST' | 'TIME_RANGE' | 'RATE_LIMITED' | 'UPSTREAM' | 'INTERNAL';

/** Thrown by the rules. The HTTP layer turns the code into a status and a message. */
export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, details?: Record<string, unknown>) {
    super(code);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}
