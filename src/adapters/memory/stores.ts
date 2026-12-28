import { DomainError } from "@/domain/errors";
import { nextTimerAt } from "@/domain/timer";
import type { Id, UserDoc } from "@/domain/types";
import type { MarkStore } from "@/ports/marks";
import type { RateStore } from "@/ports/rate";
import type { DueStore, ReserveResult, UsageStore, UserStore } from "@/ports/store";
import { encodeDoc, liveUntil, wholeMinutes } from "../document";

// For tests and local work. Each step runs without a pause, so nothing can save in between.

/** Documents are kept as JSON, so callers cannot share objects. */
export function memoryUserStore(): UserStore & DueStore {
  const docs = new Map<Id, string>();
  const tokens = new Map<string, { userId: Id; callId: Id; endsAt: number }>();

  const load = (userId: Id): UserDoc | null => {
    const json = docs.get(userId);
    return json === undefined ? null : (JSON.parse(json) as UserDoc);
  };

  return {
    async create(doc) {
      if (docs.has(doc.userId)) throw new DomainError("CONFLICT");
      docs.set(doc.userId, encodeDoc(doc, doc.userId, 1));
    },
    async read({ userId }) {
      return load(userId);
    },
    async update({ userId }, change) {
      const before = load(userId);
      if (!before) throw new DomainError("NOT_FOUND");
      const { version } = before;
      const { doc, result } = change(before);
      if (doc !== before) docs.set(userId, encodeDoc(doc, userId, version + 1));
      return result;
    },
    async erase({ userId }) {
      docs.delete(userId);
      for (const [hash, token] of tokens) if (token.userId === userId) tokens.delete(hash);
    },
    async linkToken(tokenHash, { userId, callId }, ttlSeconds) {
      tokens.set(tokenHash, { userId, callId, endsAt: Date.now() + ttlSeconds * 1000 });
    },
    async findByToken(tokenHash) {
      const token = tokens.get(tokenHash);
      if (!token) return null;
      if (token.endsAt <= Date.now()) {
        tokens.delete(tokenHash);
        return null;
      }
      return { userId: token.userId, callId: token.callId };
    },
    async dueUsers(now, limit) {
      const waiting = [...docs.keys()].flatMap((userId) => {
        const at = nextTimerAt(load(userId)!);
        return at !== null && at <= now ? [{ userId, at }] : [];
      });
      return waiting.sort((a, b) => a.at.localeCompare(b.at)).slice(0, limit).map(({ userId }) => userId);
    },
  };
}

export function memoryUsageStore(): UsageStore {
  let total = 0;
  const days = new Map<string, number>();
  const appDays = new Map<string, number>();
  const add = (map: Map<string, number>, key: string, minutes: number) => map.set(key, (map.get(key) ?? 0) + minutes);
  const live = new Map<Id, number>();
  const calls = new Map<Id, { day: string; date: string; minutes: number; settled: boolean }>();

  // Not async: reserving must not pause between looking and taking.
  const look = ({ userId, minutes: asked, date, now, caps }: Parameters<UsageStore["check"]>[0]): ReserveResult => {
    const minutes = wholeMinutes(asked);
    const nowSeconds = Math.floor(Date.parse(now) / 1000);
    if ([...live.values()].filter((until) => until > nowSeconds).length >= caps.live) return "live";
    if ((days.get(`${date}:${userId}`) ?? 0) + minutes > caps.daily) return "daily";
    if ((appDays.get(date) ?? 0) + minutes > caps.appDay) return "app_day";
    return total + minutes > caps.build ? "build" : "ok";
  };

  return {
    check: async (asked) => look(asked),
    async reserve({ callId, ...asked }) {
      if (calls.has(callId)) return "ok";
      const { userId, date, now } = asked;
      const minutes = wholeMinutes(asked.minutes);
      const nowSeconds = Math.floor(Date.parse(now) / 1000);
      for (const [id, until] of live) if (until <= nowSeconds) live.delete(id);
      const result = look(asked);
      if (result !== "ok") return result;
      const day = `${date}:${userId}`;
      total += minutes;
      add(days, day, minutes);
      add(appDays, date, minutes);
      live.set(callId, liveUntil(nowSeconds, minutes));
      calls.set(callId, { day, date, minutes, settled: false });
      return "ok";
    },
    async settle(callId, minutes) {
      const call = calls.get(callId);
      if (!call || call.settled) return;
      const used = wholeMinutes(minutes);
      total += used - call.minutes;
      add(days, call.day, used - call.minutes);
      add(appDays, call.date, used - call.minutes);
      live.delete(callId);
      // Nothing was used, so the same call may reserve again and every cap is checked.
      if (used === 0) calls.delete(callId);
      else calls.set(callId, { ...call, minutes: used, settled: true });
    },
    async release(callId) {
      live.delete(callId);
    },
    async totalMinutes() {
      return total;
    },
  };
}

export function memoryMarkStore(): MarkStore {
  const marks = new Map<string, { value: string; endsAt: number }>();
  return {
    async read(names) {
      return names.map((name) => {
        const mark = marks.get(name);
        return mark && mark.endsAt > Date.now() ? mark.value : null;
      });
    },
    async write(name, value, seconds) {
      for (const [old, { endsAt }] of marks) if (endsAt <= Date.now()) marks.delete(old);
      marks.set(name, { value, endsAt: Date.now() + seconds * 1000 });
    },
  };
}

export function memoryRateStore(): RateStore {
  const counters = new Map<string, { count: number; endsAt: number }>();
  const current = (key: string) => {
    const counter = counters.get(key);
    if (counter && counter.endsAt <= Date.now()) counters.delete(key);
    return counters.get(key);
  };

  return {
    async hit(name, who, windowSeconds) {
      const key = `${name}:${who}`;
      const counter = current(key) ?? { count: 0, endsAt: Date.now() + windowSeconds * 1000 };
      counter.count += 1;
      counters.set(key, counter);
      return counter.count;
    },
    async undo(name, who) {
      const counter = current(`${name}:${who}`);
      if (counter) counter.count -= 1;
    },
    async count(name, who) {
      return current(`${name}:${who}`)?.count ?? 0;
    },
  };
}
