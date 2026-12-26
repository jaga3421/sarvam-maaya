import { randomUUID } from "node:crypto";
import { Redis } from "@upstash/redis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectKv } from "@/adapters/kv/client";
import { kvRateStore, kvUsageStore, kvUserStore } from "@/adapters/kv/stores";
import type { Actor } from "@/ports/store";
import { allowNetworkTo } from "../setup/no-network";
import { dueContract } from "./due.contract";
import { extraContract } from "./extra.contract";
import { actorOf, AT, fullDoc } from "./sample";
import { storeContract } from "./store.contract";

// Runs only when both variables are set. `pnpm test:kv` sets them for a Redis on this machine.
const url = process.env.KV_TEST_URL;
const token = process.env.KV_TEST_TOKEN;

describe.skipIf(!url || !token)("redis", () => {
  // Every key of this run starts with this, and all are removed at the end.
  const run = `maaya:test:${randomUUID()}:`;
  const connection = { url: url!, token: token! };
  /** For looking at keys directly. */
  const inspector = () => new Redis({ ...connection, enableAutoPipelining: false });
  const make = (prefix: string) => {
    const kv = connectKv(connection);
    return { store: kvUserStore(kv, prefix), usage: kvUsageStore(kv, prefix), rate: kvRateStore(kv, prefix) };
  };
  const makeStores = async () => make(`${run}${randomUUID()}:`);

  beforeAll(() => allowNetworkTo(url!));
  afterAll(async () => {
    const redis = inspector();
    for (let cursor = "0"; ; ) {
      const [next, keys] = await redis.scan(cursor, { match: `${run}*`, count: 500 });
      if (keys.length > 0) await redis.del(...keys);
      if (next === "0") break;
      cursor = next;
    }
  });

  storeContract("kv", makeStores);
  extraContract("kv", makeStores);
  dueContract("kv", async () => (await makeStores()).store);

  it("ends a document a month after the person was last here, whatever the timer does", async () => {
    const prefix = `${run}month:`;
    const { store } = make(prefix);
    const redis = inspector();
    const doc = fullDoc();
    const key = `${prefix}user:${doc.userId}`;
    const touch = (actor: Actor) => store.update(actor, (now) => ({ doc: { ...now }, result: null }));
    await store.create(doc);
    await redis.expire(key, 100);
    await touch({ kind: "system", userId: doc.userId, reason: "timer" });
    expect(await redis.ttl(key)).toBeLessThanOrEqual(100);
    expect(await redis.hget(key, "v")).toBe(2);
    await touch(actorOf(doc.userId));
    expect(await redis.ttl(key)).toBeGreaterThan(100);

    // Gone by itself: its place in the row goes at the next look.
    await redis.del(key);
    expect(await redis.zcard(`${prefix}due`)).toBe(1);
    expect(await store.dueUsers(AT, 50)).toEqual([]);
    expect(await redis.exists(`${prefix}due`)).toBe(0);
  });

  it("uses the key names and expiry in the spec", async () => {
    const prefix = `${run}keys:`;
    const { store, usage, rate } = make(prefix);
    const redis = inspector();
    const doc = fullDoc();
    const call = doc.calls[0]!;
    await store.create(doc);
    await store.linkToken(call.tokenHash!, { userId: doc.userId, callId: call.id }, 1_800);
    await usage.reserve({
      userId: doc.userId, callId: call.id, minutes: 3, date: "2026-12-26", now: AT, caps: { daily: 10, appDay: 500, build: 190, live: 4 },
    });
    await rate.hit("invite", "someone", 600);

    const day = 24 * 60 * 60;
    const expected: Record<string, number> = {
      [`user:${doc.userId}`]: 30 * day,
      [`token:${call.tokenHash}`]: 1_800,
      "usage:total": -1,
      [`usage:day:2026-12-26:${doc.userId}`]: 3 * day,
      "usage:app-day:2026-12-26": 3 * day,
      "usage:live": -1,
      [`usage:call:${call.id}`]: 3 * day,
      "rate:invite:someone": 600,
    };
    const check = async () => {
      for (const [key, seconds] of Object.entries(expected)) {
        const left = await redis.ttl(prefix + key);
        expect(left, key).toBeLessThanOrEqual(seconds);
        expect(left, key).toBeGreaterThan(seconds < 0 ? -2 : seconds - 60);
      }
    };
    await check();
    await usage.settle(call.id, 2);
    expect(await redis.get(`${prefix}usage:app-day:2026-12-26`)).toBe(2);
    // Redis drops a sorted set when its last member leaves.
    delete expected["usage:live"];
    expect(await redis.exists(`${prefix}usage:live`)).toBe(0);
    await check();
    expect(await redis.get(`${prefix}usage:call:${call.id}`)).toEqual({
      userId: doc.userId, date: "2026-12-26", minutes: 2, settled: true,
    });
    expect(await redis.hget(`${prefix}user:${doc.userId}`, "v")).toBe(1);
  });

  it("keeps only counters after an erase, and they end by themselves", async () => {
    const prefix = `${run}erase:`;
    const { store, usage, rate } = make(prefix);
    const redis = inspector();
    const doc = fullDoc();
    const { userId } = doc;
    await store.create(doc);
    for (const { id, tokenHash } of doc.calls) if (tokenHash) await store.linkToken(tokenHash, { userId, callId: id }, 1_800);
    const [call] = doc.calls;
    await usage.reserve({ userId, callId: call!.id, minutes: 3, date: "2026-12-26", now: AT, caps: { daily: 10, appDay: 500, build: 190, live: 4 } });
    await rate.hit("ring", userId, 600);
    await store.erase({ kind: "user", userId });

    const keys = await redis.keys(`${prefix}*`);
    // A minute that was used stays used, or deleting would give new ones.
    expect(keys.map((key) => key.slice(prefix.length)).toSorted()).toEqual([
      `rate:ring:${userId}`, "usage:app-day:2026-12-26", `usage:call:${call!.id}`, `usage:day:2026-12-26:${userId}`, "usage:live", "usage:total",
    ]);
    for (const key of keys.filter((one) => !/usage:(live|total)$/.test(one))) expect(await redis.ttl(key), key).toBeGreaterThan(0);
  });

  it("never puts the command or its data in an error", async () => {
    const kv = connectKv(connection);
    const error = await kv.eval("not a script", ["private-key"], ["private-value"]).catch((reason: unknown) => reason);
    expect(String(error)).toBe("Error: Redis EVAL failed (UpstashError)");
    expect((error as Error).cause).toBeUndefined();
  });
});
