import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { UserDoc } from "@/domain/types";
import type { UsageStore, UserStore } from "@/ports/store";
import { AT, actorOf, fullDoc, sparseDoc } from "./sample";

// C1 to C16 from the low-level spec, section 6.5. Every adapter must pass them unchanged.

type Reservation = Parameters<UsageStore["reserve"]>[0];

const raise = (doc: UserDoc): UserDoc => ({
  ...doc,
  mistakes: doc.mistakes.map((mistake) => ({ ...mistake, timesRaised: mistake.timesRaised + 1 })),
});
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** `makeStores` gives stores whose usage starts at zero. */
export function storeContract(name: string, makeStores: () => Promise<{ store: UserStore; usage: UsageStore }>): void {
  describe(`${name}: documents`, () => {
    let store: UserStore;
    beforeAll(async () => {
      ({ store } = await makeStores());
    });
    const saved = async (doc = fullDoc()) => {
      await store.create(doc);
      return { doc, actor: actorOf(doc.userId) };
    };

    it("C1 create, then read, returns an equal document with version 1", async () => {
      const { doc, actor } = await saved({ ...fullDoc(), version: 7 });
      expect(await store.read(actor)).toStrictEqual({ ...doc, version: 1 });
    });

    it("C2 a second create throws CONFLICT and changes nothing", async () => {
      const { doc, actor } = await saved();
      await expect(store.create({ ...sparseDoc(), userId: doc.userId })).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await store.read(actor)).toStrictEqual(doc);
    });

    it("C3 an unknown user reads as null and cannot be updated", async () => {
      const actor = actorOf(randomUUID());
      expect(await store.read(actor)).toBeNull();
      await expect(store.update(actor, (doc) => ({ doc: { ...doc }, result: 1 }))).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(await store.read(actor)).toBeNull();
    });

    it("C4 update raises the version by exactly 1 and returns the result", async () => {
      const { doc, actor } = await saved();
      expect(await store.update(actor, (now) => ({ doc: { ...raise(now), version: 50 }, result: "done" }))).toBe("done");
      expect(await store.read(actor)).toStrictEqual({ ...raise(doc), version: 2 });
    });

    it("C5 returning the same object saves nothing", async () => {
      const { doc, actor } = await saved();
      const result = await store.update(actor, (now) => {
        now.kind = "real";
        return { doc: now, result: 5 };
      });
      expect(result).toBe(5);
      expect(await store.read(actor)).toStrictEqual(doc);
    });

    it("C6 an error in the change saves nothing and reaches the caller", async () => {
      const { doc, actor } = await saved();
      const error = new Error("from the rule");
      const change = () => {
        throw error;
      };
      await expect(store.update(actor, change)).rejects.toBe(error);
      expect(await store.read(actor)).toStrictEqual(doc);
    });

    it("C7 parallel updates are never lost", async () => {
      const { actor } = await saved();
      const all = await Promise.allSettled(
        Array.from({ length: 10 }, () => store.update(actor, (doc) => ({ doc: raise(doc), result: null }))),
      );
      const done = all.filter((one) => one.status === "fulfilled").length;
      for (const one of all) if (one.status === "rejected") expect(one.reason).toMatchObject({ code: "CONFLICT" });
      const after = await store.read(actor);
      expect(done).toBeGreaterThan(0);
      expect(after?.mistakes[0]?.timesRaised).toBe(done);
      expect(after?.version).toBe(1 + done);
    });

    it("C8 a change to several kinds at once is all there or not there", async () => {
      const { doc, actor } = await saved();
      const change = (now: UserDoc): UserDoc => ({
        ...raise(now),
        workouts: now.workouts.map((workout) => ({ ...workout, state: "moved" })),
        calls: now.calls.map((call) => ({ ...call, state: "cancelled" })),
      });
      const failing = (now: UserDoc) => {
        change(now);
        throw new Error("stopped half way");
      };
      await expect(store.update(actor, failing)).rejects.toThrow("stopped half way");
      expect(await store.read(actor)).toStrictEqual(doc);

      // Read while the change is being saved: each read is the old document or the new one, never a mix.
      const after = { ...change(doc), version: 2 };
      const saving = store.update(actor, (now) => ({ doc: change(now), result: null }));
      const reads = await Promise.all(Array.from({ length: 10 }, () => store.read(actor)));
      await saving;
      for (const read of reads) expect(read).toStrictEqual(read?.version === 1 ? doc : after);
      expect(await store.read(actor)).toStrictEqual(after);
    });

    it("C9 one user's actor never reaches another user's document", async () => {
      const a = await saved();
      const b = await saved();
      expect((await store.read(a.actor))?.userId).toBe(a.doc.userId);
      await store.update(a.actor, (doc) => ({ doc: { ...raise(doc), userId: b.doc.userId }, result: null }));
      expect(await store.read(b.actor)).toStrictEqual(b.doc);
      expect(await store.read(a.actor)).toStrictEqual({ ...raise(a.doc), version: 2 });
      await store.erase(a.actor);
      expect(await store.read(b.actor)).toStrictEqual(b.doc);
    });

    it.each([["present", fullDoc], ["absent", sparseDoc]])("C10 optional fields survive when %s", async (_, make) => {
      const { doc, actor } = await saved(make());
      expect(await store.read(actor)).toStrictEqual(doc);
      await store.update(actor, (now) => ({ doc: { ...now }, result: null }));
      expect(await store.read(actor)).toStrictEqual({ ...doc, version: 2 });
    });

    it("C11 a token finds its call until it expires", async () => {
      const { doc } = await saved();
      const call = doc.calls[0]!;
      const ref = { userId: doc.userId, callId: call.id };
      await store.linkToken(call.tokenHash!, ref, 60);
      expect(await store.findByToken(call.tokenHash!)).toStrictEqual(ref);
      expect(await store.findByToken(randomUUID())).toBeNull();

      await store.linkToken(call.tokenHash!, ref, 1);
      await wait(1_300);
      expect(await store.findByToken(call.tokenHash!)).toBeNull();
    });

    it("C12 erase removes the document and its tokens, and twice is fine", async () => {
      const { doc, actor } = await saved();
      const call = doc.calls[0]!;
      await store.linkToken(call.tokenHash!, { userId: doc.userId, callId: call.id }, 60);
      await store.erase(actor);
      expect(await store.read(actor)).toBeNull();
      expect(await store.findByToken(call.tokenHash!)).toBeNull();
      await expect(store.erase(actor)).resolves.toBeUndefined();
    });
  });

  describe(`${name}: usage`, () => {
    const caps = { daily: 10, appDay: 500, build: 190, live: 4 };
    const request = (change: Partial<Reservation> = {}): Reservation => ({
      userId: randomUUID(), callId: randomUUID(), minutes: 3, date: "2026-12-26", now: AT, caps, ...change,
    });

    it("C13 stops at each cap with the right word, and exactly at the cap is ok", async () => {
      const daily = (await makeStores()).usage;
      const userId = randomUUID();
      expect(await daily.reserve(request({ userId, minutes: 6 }))).toBe("ok");
      expect(await daily.reserve(request({ userId, minutes: 5 }))).toBe("daily");
      expect(await daily.reserve(request({ userId, minutes: 4 }))).toBe("ok");
      expect(await daily.reserve(request({ userId, minutes: 1 }))).toBe("daily");
      expect(await daily.reserve(request({ userId, minutes: 10, date: "2026-12-27" }))).toBe("ok");
      expect(await daily.totalMinutes()).toBe(20);

      const build = (await makeStores()).usage;
      const small = { ...caps, build: 7 };
      expect(await build.reserve(request({ minutes: 4, caps: small }))).toBe("ok");
      expect(await build.reserve(request({ minutes: 4, caps: small }))).toBe("build");
      expect(await build.reserve(request({ minutes: 3, caps: small }))).toBe("ok");
      expect(await build.reserve(request({ minutes: 1, caps: small }))).toBe("build");

      const live = (await makeStores()).usage;
      const two = { ...caps, live: 2 };
      expect(await live.reserve(request({ caps: two }))).toBe("ok");
      expect(await live.reserve(request({ caps: two }))).toBe("ok");
      expect(await live.reserve(request({ caps: two }))).toBe("live");
      // A 3-minute call that nobody settled stops counting as live after 4 minutes.
      expect(await live.reserve(request({ caps: two, now: "2026-12-26T01:33:59.000Z" }))).toBe("live");
      expect(await live.reserve(request({ caps: two, now: "2026-12-26T01:34:00.000Z" }))).toBe("ok");
    });

    it("C13 check gives the same words as reserve and takes nothing", async () => {
      const { usage } = await makeStores();
      const caps = { daily: 6, appDay: 500, build: 9, live: 2 };
      const [one, two] = [randomUUID(), randomUUID()];
      const ask = (change: Partial<Reservation> = {}) => usage.check(request({ userId: one, minutes: 3, caps, ...change }));
      expect([await ask(), await ask(), await usage.totalMinutes()]).toEqual(["ok", "ok", 0]);
      await usage.reserve(request({ userId: one, minutes: 3, caps }));
      expect([await ask({ minutes: 4 }), await ask()]).toEqual(["daily", "ok"]);
      expect(await ask({ userId: two, minutes: 6, caps: { ...caps, build: 8 } })).toBe("build");
      await usage.reserve(request({ userId: two, minutes: 3, caps }));
      expect(await ask()).toBe("live");
      expect(await ask({ now: "2026-12-26T02:30:00.000Z" })).toBe("ok");
    });

    it("C13 stops everybody at the minutes of one day, and gives back to the day the call began", async () => {
      const { usage } = await makeStores();
      const small = { ...caps, appDay: 7 };
      const first = request({ minutes: 4, caps: small });
      expect(await usage.reserve(first)).toBe("ok");
      expect(await usage.check(request({ minutes: 4, caps: small }))).toBe("app_day");
      expect(await usage.reserve(request({ minutes: 4, caps: small }))).toBe("app_day");
      expect(await usage.reserve(request({ minutes: 3, caps: small }))).toBe("ok");
      expect(await usage.reserve(request({ minutes: 1, caps: small }))).toBe("app_day");
      expect(await usage.reserve(request({ minutes: 7, caps: small, date: "2026-12-27" }))).toBe("ok");
      // One minute was used, so three of the first day are free again, and none of the second.
      await usage.settle(first.callId, 1);
      expect(await usage.check(request({ minutes: 4, caps: small }))).toBe("app_day");
      expect(await usage.check(request({ minutes: 1, caps: small, date: "2026-12-27" }))).toBe("app_day");
      expect(await usage.reserve(request({ minutes: 3, caps: small }))).toBe("ok");
    });

    it("C16 parallel reservations never pass the minutes of one day", async () => {
      const { usage } = await makeStores();
      const results = await Promise.all(Array.from({ length: 8 }, () => usage.reserve(request({ caps: { ...caps, live: 50, appDay: 10 } }))));
      expect(results.filter((result) => result === "ok")).toHaveLength(3);
      expect(results.filter((result) => result === "app_day")).toHaveLength(5);
      expect(await usage.totalMinutes()).toBe(9);
    });

    it("C14 the same call reserves once", async () => {
      const { usage } = await makeStores();
      const same = request();
      expect(await usage.reserve(same)).toBe("ok");
      expect(await usage.reserve(same)).toBe("ok");
      expect(await usage.totalMinutes()).toBe(3);
    });

    it("C15 a released call frees its live place and keeps its minutes until it is settled", async () => {
      const { usage } = await makeStores();
      const one = request({ minutes: 3, caps: { ...caps, live: 1 } });
      const two = { ...one, callId: randomUUID() };
      expect(await usage.reserve(one)).toBe("ok");
      expect(await usage.reserve(two)).toBe("live");
      await usage.release(one.callId);
      await usage.release(one.callId);
      expect(await usage.reserve(two)).toBe("ok");
      expect(await usage.totalMinutes()).toBe(6);
      await usage.settle(one.callId, 1);
      expect(await usage.totalMinutes()).toBe(4);
    });

    it("C15 settle lowers the totals once", async () => {
      const { usage } = await makeStores();
      const one = request({ minutes: 10, caps: { ...caps, live: 1 } });
      const more = (minutes: number) => usage.reserve({ ...one, callId: randomUUID(), minutes });
      await usage.reserve(one);
      expect(await more(1)).toBe("live");
      await usage.settle(one.callId, 4);
      expect(await usage.totalMinutes()).toBe(4);
      await usage.settle(one.callId, 0);
      expect(await usage.totalMinutes()).toBe(4);
      // The day and the live place were given back too.
      expect(await more(7)).toBe("daily");
      expect(await more(6)).toBe("ok");
      expect(await usage.totalMinutes()).toBe(10);

      const unused = request({ minutes: 3, now: "2026-12-26T02:00:00.000Z" });
      expect(await usage.reserve(unused)).toBe("ok");
      await usage.settle(unused.callId, 0);
      await usage.settle(randomUUID(), 5);
      expect(await usage.totalMinutes()).toBe(10);
    });

    it("C15 a call settled at 0 can reserve again, and every cap is checked", async () => {
      const { usage } = await makeStores();
      const call = request({ caps: { daily: 4, appDay: 500, build: 4, live: 1 } });
      expect(await usage.reserve(call)).toBe("ok");
      await usage.settle(call.callId, 0);
      await usage.settle(call.callId, 0);
      expect(await usage.totalMinutes()).toBe(0);

      expect(await usage.reserve(call)).toBe("ok");
      expect(await usage.totalMinutes()).toBe(3);
      const other = (change: Partial<Reservation>) => usage.reserve({ ...call, callId: randomUUID(), ...change });
      expect(await other({})).toBe("live");
      expect(await other({ caps: { ...call.caps, live: 2 } })).toBe("daily");
      expect(await other({ caps: { ...call.caps, live: 2 }, userId: randomUUID() })).toBe("build");

      // The caps can also refuse the second try of the same call.
      await usage.settle(call.callId, 0);
      expect(await other({ minutes: 2 })).toBe("ok");
      expect(await usage.reserve(call)).toBe("live");
      expect(await usage.reserve({ ...call, caps: { ...call.caps, live: 2 } })).toBe("daily");
    });

    it("C15 a call settled with minutes used still counts once", async () => {
      const { usage } = await makeStores();
      const call = request();
      await usage.reserve(call);
      await usage.settle(call.callId, 2);
      expect(await usage.reserve(call)).toBe("ok");
      await usage.settle(call.callId, 0);
      expect(await usage.totalMinutes()).toBe(2);
    });

    it("C16 parallel reservations never pass the live cap", async () => {
      const { usage } = await makeStores();
      const results = await Promise.all(Array.from({ length: 8 }, () => usage.reserve(request())));
      expect(results.filter((result) => result === "ok")).toHaveLength(4);
      expect(results.filter((result) => result === "live")).toHaveLength(4);
      expect(await usage.totalMinutes()).toBe(12);
    });
  });
}
