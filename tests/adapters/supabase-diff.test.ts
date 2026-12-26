import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { checkFields, clean, diff, isSame } from "@/adapters/supabase/diff";
import { supabaseUserStore } from "@/adapters/supabase/stores";
import type { UserDoc } from "@/domain/types";
import { AT, fullDoc } from "../contract/sample";

const diffAt = (after: UserDoc, before = doc) => diff(before, after, AT);
const doc: UserDoc = { ...fullDoc(), restUntil: AT };
const [workout, set, call, device] = [doc.workouts[0]!, doc.sets[0]!, doc.calls[0]!, doc.devices[0]!];

it("sends nothing when nothing differs, whatever the order of the keys", () => {
  const turned = (value: unknown): unknown => (Array.isArray(value) ? value.map(turned)
    : typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).reverse().map(([key, inside]) => [key, turned(inside)])) : value);
  expect(diffAt(turned(doc) as UserDoc)).toEqual({});
});

it("sends whole items that are new or differ, and no others", () => {
  const added = { ...call, id: randomUUID() };
  const later = { ...set, id: randomUUID() };
  const moved = { ...workout, state: "moved" as const };
  expect(diffAt({ ...doc, workouts: [moved], calls: [...doc.calls, added], sets: [set, later] })).toEqual({ workouts: [moved], calls: [added], sets: [later] });
});

it("sends what was taken away", () => {
  const { restUntil: _, ownPlan: ___, ...rested } = doc;
  expect(diffAt({ ...rested, profile: null, consents: {}, devices: [] })).toEqual({
    restUntil: null, ownPlan: null, profile: null, consents: {}, removedDevices: [device.id],
  });
  const { log: __, ownDay: ____, ...open } = workout;
  expect(diffAt({ ...doc, workouts: [open] })).toEqual({ workouts: [open] });
});

it.each<[string, Partial<UserDoc>]>([
  ["workouts", { workouts: [] }], ["sets", { sets: [] }], ["mistakes", { mistakes: [] }], ["calls", { calls: [call] }],
  ["sets", { sets: [{ ...set, reps: 9 }] }], ["kind", { kind: "real" }], ["createdAt", { createdAt: "2026-12-26T01:30:00.001Z" }],
])("refuses a change of %s that would be lost", (part, change) => {
  expect(() => diffAt({ ...doc, ...change })).toThrow(`cannot save: ${part}`);
});

it("lets old things go, and the reps of a set", () => {
  const old = { ...workout, date: "2026-12-19" };
  const oldCall = { ...call, endedAt: "2026-12-19T23:59:59.999Z" };
  const before = { ...doc, workouts: [old], calls: [oldCall] };
  expect(diffAt({ ...before, workouts: [], sets: [], calls: [] }, before)).toEqual({
    removedWorkouts: [old.id], removedSets: [set.id], removedCalls: [call.id],
  });
  expect(diffAt({ ...doc, sets: [{ ...set, perRep: [] }] })).toEqual({ sets: [{ ...set, perRep: [] }] });
  const day = { ...doc, workouts: [{ ...workout, date: "2026-12-20" }], calls: [{ ...oldCall, endedAt: "2026-12-20T00:00:00.000Z" }] };
  expect(() => diffAt({ ...day, sets: [], workouts: [] }, day)).toThrow("workouts");
  expect(() => diffAt({ ...day, calls: [] }, day)).toThrow("calls");
});

it("lets a typed set of an open workout go, and no other", () => {
  const open = { ...doc, workouts: [{ ...workout, state: "in_progress" as const }], sets: [{ ...set, source: "typed" as const }] };
  expect(diffAt({ ...open, sets: [] }, open)).toEqual({ removedSets: [set.id] });
  const checked = { ...open, sets: [set] };
  expect(() => diffAt({ ...checked, sets: [] }, checked)).toThrow("sets");
});

it("refuses a part that has no place in the database", () => {
  expect(() => checkFields(doc)).not.toThrow();
  const more = { added: "private words" };
  for (const name of ["workouts", "sets", "mistakes", "calls", "devices"] as const) {
    expect(() => checkFields({ ...doc, [name]: [{ ...doc[name][0], ...more }] })).toThrow(new Error(`A change that the database cannot save: ${name}.added`));
  }
  expect(() => checkFields({ ...doc, ...more } as UserDoc)).toThrow(new Error("A change that the database cannot save: doc.added"));
});

it("a reply to a save that is no number is an error, and the change is not made again", async () => {
  for (const reply of [null, "2", 1.5, -1, {}, undefined]) {
    let [saves, changes] = [0, 0];
    const call = async (name: string) => (name === "load_user_doc" ? structuredClone(doc) : (saves++, reply));
    const store = supabaseUserStore({ server: { call, removeUser: async () => {} }, session: async () => ({ call }), now: () => AT });
    const change = store.update({ kind: "user", userId: doc.userId }, (now) => (changes++, { doc: { ...now, consents: {} }, result: null }));
    await expect(change, String(reply)).rejects.toThrow("commit_user_doc failed (unreadable reply)");
    await expect(store.create(doc), String(reply)).rejects.toThrow("unreadable reply");
    expect([saves, changes]).toEqual([2, 1]);
  }
});

it("compares JSON", () => {
  expect(isSame({ a: 1, b: undefined }, { a: 1 })).toBe(true);
  expect(isSame([1, 2], [2, 1])).toBe(false);
  expect(isSame([], {})).toBe(false);
  expect(isSame({ a: null }, {})).toBe(false);
  expect(isSame({ a: { b: [1] } }, { a: { b: [1, 2] } })).toBe(false);
});

it("cleans text and names, and keeps whole emojis", () => {
  expect(clean({ "a\0": ["x\0y", "\ud83d", "💪 மா", 1, null, true] })).toEqual({ a: ["xy", "\ufffd", "💪 மா", 1, null, true] });
});
