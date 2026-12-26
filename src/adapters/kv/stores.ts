import { DomainError } from "@/domain/errors";
import type { Id, UserDoc } from "@/domain/types";
import type { RateStore } from "@/ports/rate";
import type { ReserveResult, UsageStore, UserStore } from "@/ports/store";
import { encodeDoc, liveUntil, wholeMinutes } from "../document";
import type { Kv } from "./client";
import { CHECK, RESERVE } from "./reserve";
import { SAVE } from "./save";
import { RELEASE, SETTLE } from "./settle";

/** Tests pass their own prefix, so they never touch the app's keys. */
export const KEY_PREFIX = "maaya:v1:";

const USER_SECONDS = 30 * 24 * 60 * 60;
const TRIES = 5;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function kvUserStore(kv: Kv, prefix = KEY_PREFIX): UserStore {
  const userKey = (userId: Id) => `${prefix}user:${userId}`;
  const tokenKey = (tokenHash: string) => `${prefix}token:${tokenHash}`;

  const load = async (userId: Id): Promise<UserDoc | null> => {
    const json = await kv.hget(userKey(userId), "d");
    return json === null ? null : (JSON.parse(json) as UserDoc);
  };
  /** 1 saved, 0 somebody else saved first, -1 no such user. Version 0 means "must not exist yet". */
  const save = async (doc: UserDoc, userId: Id, from: number): Promise<number> => {
    const json = encodeDoc(doc, userId, from + 1);
    return Number(await kv.eval(SAVE, [userKey(userId)], [String(from), String(from + 1), json, String(USER_SECONDS)]));
  };

  return {
    async create(doc) {
      if ((await save(doc, doc.userId, 0)) !== 1) throw new DomainError("CONFLICT");
    },
    read: ({ userId }) => load(userId),
    async update({ userId }, change) {
      for (let attempt = 1; ; attempt++) {
        const before = await load(userId);
        if (!before) throw new DomainError("NOT_FOUND");
        const { version } = before;
        const { doc, result } = change(before);
        if (doc === before) return result;
        const saved = await save(doc, userId, version);
        if (saved === 1) return result;
        if (saved === -1) throw new DomainError("NOT_FOUND");
        if (attempt === TRIES) throw new DomainError("CONFLICT");
        await pause(20 * 2 ** attempt + Math.random() * 20);
      }
    },
    async erase({ userId }) {
      const doc = await load(userId);
      const hashes = doc?.calls.flatMap((call) => call.tokenHash ?? []) ?? [];
      await kv.del([userKey(userId), ...hashes.map(tokenKey)]);
    },
    async linkToken(tokenHash, { userId, callId }, ttlSeconds) {
      await kv.set(tokenKey(tokenHash), JSON.stringify({ userId, callId }), ttlSeconds);
    },
    async findByToken(tokenHash) {
      const json = await kv.get(tokenKey(tokenHash));
      return json === null ? null : (JSON.parse(json) as { userId: Id; callId: Id });
    },
  };
}

export function kvUsageStore(kv: Kv, prefix = KEY_PREFIX): UsageStore {
  const total = `${prefix}usage:total`;
  const live = `${prefix}usage:live`;
  const dayKey = (date: string, userId: Id) => `${prefix}usage:day:${date}:${userId}`;
  const appDayKey = (date: string) => `${prefix}usage:app-day:${date}`;
  const callKey = (callId: Id) => `${prefix}usage:call:${callId}`;

  return {
    async check({ userId, minutes, date, now, caps }) {
      const args = [wholeMinutes(minutes), Math.floor(Date.parse(now) / 1000), caps.daily, caps.build, caps.live, caps.appDay];
      return (await kv.eval(CHECK, [total, dayKey(date, userId), live, appDayKey(date)], args.map(String))) as ReserveResult;
    },
    async reserve({ userId, callId, minutes: asked, date, now, caps }) {
      const minutes = wholeMinutes(asked);
      const nowSeconds = Math.floor(Date.parse(now) / 1000);
      const record = JSON.stringify({ userId, date, minutes, settled: false });
      const args = [callId, minutes, nowSeconds, liveUntil(nowSeconds, minutes), caps.daily, caps.build, caps.live, record, caps.appDay];
      const keys = [total, dayKey(date, userId), live, callKey(callId), appDayKey(date)];
      return (await kv.eval(RESERVE, keys, args.map(String))) as ReserveResult;
    },
    async settle(callId, minutes) {
      // Read first only to learn the day keys. The script reads the record again and decides.
      const json = await kv.get(callKey(callId));
      if (json === null) return;
      const { date, userId } = JSON.parse(json) as { date: string; userId: Id };
      await kv.eval(SETTLE, [total, dayKey(date, userId), live, callKey(callId), appDayKey(date)], [callId, String(wholeMinutes(minutes))]);
    },
    async release(callId) {
      await kv.eval(RELEASE, [live], [callId]);
    },
    async totalMinutes() {
      return Number((await kv.get(total)) ?? 0);
    },
  };
}

// The count and its end are set together, so a counter can never be left without an end.
const HIT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return count
`;

// A counter that has just ended must not come back without an end.
const UNDO = `
if redis.call('EXISTS', KEYS[1]) == 1 then redis.call('DECR', KEYS[1]) end
return 1
`;

export function kvRateStore(kv: Kv, prefix = KEY_PREFIX): RateStore {
  const key = (name: string, who: string) => `${prefix}rate:${name}:${who}`;
  return {
    hit: async (name, who, windowSeconds) => Number(await kv.eval(HIT, [key(name, who)], [String(windowSeconds)])),
    undo: async (name, who) => void (await kv.eval(UNDO, [key(name, who)], [])),
    count: async (name, who) => Number((await kv.get(key(name, who))) ?? 0),
  };
}
