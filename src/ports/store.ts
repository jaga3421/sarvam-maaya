import type { Id, Instant, LocalDate, UserDoc } from '@/domain/types';

export type Actor =
  | { kind: 'user'; userId: Id }                              // built only in server/session.ts
  | { kind: 'system'; userId: Id; reason: 'voice_hook' | 'timer' | 'ring' };

export interface UserStore {
  /** Saves a new document with version 1. Throws CONFLICT if the user exists. */
  create(doc: UserDoc): Promise<void>;
  /** Null when there is no such user. */
  read(actor: Actor): Promise<UserDoc | null>;
  /**
   * Reads, applies `change`, and saves only if nobody saved in between. On a clash it reads again and
   * calls `change` again, so `change` must be pure. If `change` returns the same `doc` object, nothing is saved.
   * Throws NOT_FOUND, or CONFLICT after 5 clashes. Errors thrown by `change` pass through and save nothing.
   */
  update<T>(actor: Actor, change: (doc: UserDoc) => { doc: UserDoc; result: T }): Promise<T>;
  /** Removes everything about the user. Removing twice is fine. */
  erase(actor: Actor): Promise<void>;
  /** Remembers which call a token belongs to. Only the hash is ever passed in. */
  linkToken(tokenHash: string, ref: { userId: Id; callId: Id }, ttlSeconds: number): Promise<void>;
  findByToken(tokenHash: string): Promise<{ userId: Id; callId: Id } | null>;
}

export type ReserveResult = 'ok' | 'daily' | 'app_day' | 'build' | 'live';
export interface UsageStore {
  /** Checks all caps and reserves in one step. The same callId twice is 'ok' and counts once. */
  reserve(r: { userId: Id; callId: Id; minutes: number; date: LocalDate; now: Instant;
               caps: { /** One person's day. */ daily: number; /** Everybody's day. */ appDay: number; build: number; live: number } }): Promise<ReserveResult>;
  /** What `reserve` would say about a new call now. Reserves nothing. */
  check(r: Omit<Parameters<UsageStore['reserve']>[0], 'callId'>): Promise<ReserveResult>;
  /** Replaces the reservation with the minutes used. Only the first call counts. 0 releases it. */
  settle(callId: Id, minutes: number): Promise<void>;
  /** The call is over, so another one may go live. Its minutes stay reserved until `settle`. */
  release(callId: Id): Promise<void>;
  totalMinutes(): Promise<number>;
}

export interface DueStore {
  /** People for whom the timer has something to do now, by `nextTimerAt`, the longest waiting first. */
  dueUsers(now: Instant, limit: number): Promise<Id[]>;
}
