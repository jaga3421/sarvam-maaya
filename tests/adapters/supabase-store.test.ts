import { expect, it, vi } from "vitest";
import { type ServerDb, SupabaseError } from "@/adapters/supabase/client";
import { supabaseUserStore } from "@/adapters/supabase/stores";
import type { UserDoc } from "@/domain/types";
import { actorOf, fullDoc } from "../contract/sample";

/** A database whose saves give these answers one after the other. A text is the code of an error. */
function make(...answers: (number | string)[]) {
  const doc = fullDoc();
  const call = vi.fn<ServerDb["call"]>(async (name) => {
    if (name === "load_user_doc") return structuredClone(doc);
    const answer = answers.shift()!;
    if (typeof answer === "string") throw new SupabaseError(name, answer);
    return answer;
  });
  const server = { call, removeUser: async () => {} };
  const store = supabaseUserStore({ server, session: async () => server });
  const saves = () => call.mock.calls.filter(([name]) => name === "commit_user_doc").map(([, args]) => args);
  return { doc, saves, update: (change: (now: UserDoc) => UserDoc) => store.update(actorOf(doc.userId), (now) => ({ doc: change(now), result: "ok" })) };
}
const failOnce = (now: UserDoc): UserDoc => ({ ...now, devices: now.devices.map((device) => ({ ...device, failures: 1 })) });

it("reads and saves again when somebody was first or the database stopped it, and sends only what changed", async () => {
  const { doc, saves, update } = make(0, "40P01", "40001", 2);
  expect(await update(failOnce)).toBe("ok");
  const save = { p_user_id: doc.userId, p_expected: 1, p_changes: { devices: [{ ...doc.devices[0]!, failures: 1 }] } };
  expect(saves()).toEqual([save, save, save, save]);
});

it("gives up after five tries, and at once on any other error", async () => {
  const busy = make("40P01", "40P01", "40P01", "40P01", "40P01");
  await expect(busy.update(failOnce)).rejects.toMatchObject({ code: "CONFLICT" });
  const broken = make("23503");
  await expect(broken.update(failOnce)).rejects.toThrow("Supabase commit_user_doc failed (23503)");
  expect([busy.saves().length, broken.saves().length]).toEqual([5, 1]);
});

it("saves a change that was made in place", async () => {
  const { saves, update } = make(2);
  await update((now) => {
    now.consents = {};
    return { ...now };
  });
  expect(saves()).toMatchObject([{ p_changes: { consents: {} } }]);
});
