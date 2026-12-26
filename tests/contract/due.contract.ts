import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { addMinutes, addSeconds } from "@/domain/time";
import type { Call, UserDoc } from "@/domain/types";
import type { DueStore, UserStore } from "@/ports/store";
import { actorOf, AT, sparseDoc } from "./sample";

const call = (changes: Partial<Call>): Call => ({
  id: randomUUID(), workoutId: randomUUID(), kind: "pre_workout", dueAt: AT, state: "scheduled", attempt: 1, origin: "plan", events: [], ...changes,
});
const person = (...calls: Partial<Call>[]): UserDoc => ({ ...sparseDoc(), calls: calls.map(call) });

/** How the timer finds the people it has to look at. */
export function dueContract(name: string, makeStore: () => Promise<UserStore & DueStore>): void {
  describe(`${name}: due people`, () => {
    it("names those whose time has come, the longest waiting first, up to the limit", async () => {
      const store = await makeStore();
      const people = [
        person({ dueAt: addMinutes(AT, -2) }, { dueAt: addMinutes(AT, 60) }), person({ dueAt: AT }), person({ dueAt: addMinutes(AT, -5) }),
        person({ dueAt: addSeconds(AT, 1) }), person({ state: "completed" }), person(),
      ];
      for (const doc of people) await store.create(doc);
      const ids = people.map(({ userId }) => userId);
      expect(await store.dueUsers(AT, 50)).toEqual([ids[2], ids[0], ids[1]]);
      expect(await store.dueUsers(AT, 2)).toEqual([ids[2], ids[0]]);
      expect(await store.dueUsers(addMinutes(AT, -6), 50)).toEqual([]);
    });

    it.each<[string, Partial<Call>, number]>([
      ["a ring after 60 seconds", { state: "ringing", ringingAt: AT }, 60],
      ["a call after 6 minutes", { state: "in_call", answeredAt: AT }, 360],
    ])("also names people with %s", async (_, changes, seconds) => {
      const store = await makeStore();
      const doc = person({ ...changes, dueAt: addMinutes(AT, -1) });
      await store.create(doc);
      expect(await store.dueUsers(addSeconds(AT, seconds - 1), 50)).toEqual([]);
      expect(await store.dueUsers(addSeconds(AT, seconds), 50)).toEqual([doc.userId]);
    });

    it("follows every save, and forgets a person who is erased", async () => {
      const store = await makeStore();
      const doc = person({});
      const actor = actorOf(doc.userId);
      const to = (changes: Partial<Call>) =>
        store.update(actor, (now) => ({ doc: { ...now, calls: now.calls.map((item) => ({ ...item, ...changes })) }, result: null }));
      await store.create(doc);
      await to({ dueAt: addMinutes(AT, 5) });
      expect(await store.dueUsers(AT, 50)).toEqual([]);
      expect(await store.dueUsers(addMinutes(AT, 5), 50)).toEqual([doc.userId]);
      await to({ state: "cancelled" });
      expect(await store.dueUsers(addMinutes(AT, 5), 50)).toEqual([]);
      await to({ state: "scheduled" });
      await store.erase(actor);
      expect(await store.dueUsers(addMinutes(AT, 5), 50)).toEqual([]);
    });
  });
}
