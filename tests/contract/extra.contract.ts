import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { RateStore } from "@/ports/rate";
import type { UserStore } from "@/ports/store";
import { actorOf, fullDoc } from "./sample";

// Rules every adapter follows that are not in C1 to C16: the size limit in section 4, and the counter in 6.3.

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function extraContract(name: string, makeStores: () => Promise<{ store: UserStore; rate: RateStore }>): void {
  describe(`${name}: size and rate`, () => {
    it("keeps a large document and refuses one over 400 KB", async () => {
      const { store } = await makeStores();
      const doc = fullDoc();
      const actor = actorOf(doc.userId);
      const withNote = (note: string) => (now: typeof doc) => ({
        doc: { ...now, workouts: now.workouts.map((workout) => ({ ...workout, log: { ...workout.log!, note } })) },
        result: null,
      });
      await store.create(doc);
      await store.update(actor, withNote("a".repeat(390_000)));
      const large = await store.read(actor);
      expect(large?.workouts[0]?.log?.note).toHaveLength(390_000);
      // Fewer characters, but three bytes each.
      await expect(store.update(actor, withNote("ம".repeat(140_000)))).rejects.toMatchObject({ code: "TOO_LARGE" });
      expect(await store.read(actor)).toStrictEqual(large);
    });

    it("counts tries for each name and each person until the window ends", async () => {
      const { rate } = await makeStores();
      const who = randomUUID();
      expect(await rate.count("invite", who)).toBe(0);
      expect(await rate.hit("invite", who, 1)).toBe(1);
      expect(await rate.hit("invite", who, 1)).toBe(2);
      expect(await rate.count("invite", who)).toBe(2);
      await rate.undo("invite", who);
      expect(await rate.count("invite", who)).toBe(1);
      expect(await rate.count("lab", who)).toBe(0);
      expect(await rate.hit("invite", randomUUID(), 1)).toBe(1);
      await wait(1_300);
      await rate.undo("invite", who);
      expect(await rate.count("invite", who)).toBe(0);
      expect(await rate.hit("invite", who, 60)).toBe(1);
    });
  });
}
