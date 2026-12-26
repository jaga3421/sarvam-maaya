import { DomainError } from "@/domain/errors";
import { LIMITS } from "@/domain/limits";
import type { Id, Instant, UserDoc } from "@/domain/types";
import type { Actor, DueStore, ReserveResult, UsageStore, UserStore } from "@/ports/store";
import { encodeDoc, wholeMinutes } from "../document";
import { type Db, type ServerDb, SupabaseError } from "./client";
import { type Changes, checkFields, clean, diff } from "./diff";

const TRIES = 5;
/** Two saves stood in each other's way, and the database stopped this one before it changed anything. */
const STOPPED = ["40001", "40P01"];
/** A row that must belong to somebody who is not there. */
const NO_ACCOUNT = "23503";
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Anything else is no answer to rely on. It must not count as 0: the change may be saved, and would be made again. */
function wholeNumber(name: string, reply: unknown): number {
  if (typeof reply === "number" && Number.isSafeInteger(reply) && reply >= 0) return reply;
  throw new SupabaseError(name, "unreadable reply");
}

export interface Connections {
  server: ServerDb;
  /** The connection of the person who made the current request. The database then shows only what is theirs. */
  session: (userId: Id) => Promise<Db>;
  /** Only for tests with another date. */
  now?: () => Instant;
}

export function supabaseUserStore({ server, session, now = () => new Date().toISOString() }: Connections): UserStore {
  const load = async ({ kind, userId }: Actor): Promise<UserDoc | null> => {
    const db = kind === "user" ? await session(userId) : server;
    const doc = (await db.call("load_user_doc", { p_user_id: userId })) as UserDoc | null;
    if (doc && (doc.schema !== 1 || doc.userId !== userId)) throw new Error("Supabase gave another document than the one asked for");
    return doc;
  };
  /** The new version, or 0 when somebody else saved first. */
  const commit = async (userId: Id, from: number, changes: Changes): Promise<number> =>
    wholeNumber("commit_user_doc", await server.call("commit_user_doc", { p_user_id: userId, p_expected: from, p_changes: changes }));
  /** The document as it will be saved. Throws when it is too large, or has something that would be lost. */
  const ready = (doc: UserDoc, userId: Id, version: number): UserDoc => {
    const saved = clean(JSON.parse(encodeDoc(doc, userId, version)) as UserDoc);
    checkFields(saved);
    return saved;
  };

  return {
    async create(doc) {
      const version = await commit(doc.userId, 0, ready(doc, doc.userId, 1)).catch((error: unknown) => {
        // The account behind a session that still looks good was deleted.
        if (error instanceof SupabaseError && error.code === NO_ACCOUNT) throw new DomainError("NOT_SIGNED_IN");
        throw error;
      });
      if (version === 0) throw new DomainError("CONFLICT");
    },
    read: load,
    async update(actor, change) {
      for (let attempt = 1; ; attempt++) {
        const before = await load(actor);
        if (!before) throw new DomainError("NOT_FOUND");
        // Kept apart, so that a change made in place is noticed too.
        const saved = structuredClone(before);
        const { doc, result } = change(before);
        if (doc === before) return result;
        const changes = diff(saved, ready(doc, actor.userId, saved.version + 1), now());
        const version = await commit(actor.userId, saved.version, changes).catch((error: unknown) => {
          if (error instanceof SupabaseError && STOPPED.includes(error.code)) return 0;
          throw error;
        });
        if (version > 0) return result;
        if (attempt === TRIES) throw new DomainError("CONFLICT");
        await pause(20 * 2 ** attempt + Math.random() * 20);
      }
    },
    /** Everything else goes with the person. Their minutes stay for the shared limits, without a name. */
    erase: ({ userId }) => server.removeUser(userId),
    async linkToken(tokenHash, { userId, callId }, ttlSeconds) {
      await server.call("link_token", { p_token_hash: tokenHash, p_user_id: userId, p_call_id: callId, p_seconds: ttlSeconds });
    },
    findByToken: async (tokenHash) => (await server.call("find_token", { p_token_hash: tokenHash })) as { userId: Id; callId: Id } | null,
  };
}

export function supabaseUsageStore(server: Db): UsageStore {
  const asked = ({ userId, minutes, date, now, caps }: Parameters<UsageStore["check"]>[0]) => ({
    p_user_id: userId, p_minutes: wholeMinutes(minutes), p_date: date, p_now: now,
    p_daily: caps.daily, p_app_day: caps.appDay, p_build: caps.build, p_live: caps.live,
  });
  return {
    check: async (r) => (await server.call("check_minutes", asked(r))) as ReserveResult,
    reserve: async (r) => (await server.call("reserve_minutes", { ...asked(r), p_call_id: r.callId })) as ReserveResult,
    settle: async (callId, minutes) => void (await server.call("settle_minutes", { p_call_id: callId, p_minutes: wholeMinutes(minutes) })),
    release: async (callId) => void (await server.call("release_minutes", { p_call_id: callId })),
    totalMinutes: async () => wholeNumber("total_minutes", await server.call("total_minutes", {})),
  };
}

export const supabaseDueStore = (server: Db): DueStore => ({
  dueUsers: async (now, limit) => (await server.call("due_users", {
    p_now: now, p_ring_timeout: `${LIMITS.ringSeconds} seconds`, p_call_timeout: `${LIMITS.callStaleMinutes} minutes`, p_limit: limit,
  })) as Id[],
});
