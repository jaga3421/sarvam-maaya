import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { clean, diff, isSame } from "@/adapters/supabase/diff";
import type { UserDoc } from "@/domain/types";
import { AT, fullDoc } from "../contract/sample";

const doc: UserDoc = { ...fullDoc(), restUntil: AT };
const [workout, set, call, device] = [doc.workouts[0]!, doc.sets[0]!, doc.calls[0]!, doc.devices[0]!];

it("sends nothing when nothing differs, whatever the order of the keys", () => {
  const turned = (value: unknown): unknown => (Array.isArray(value) ? value.map(turned)
    : typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).reverse().map(([key, inside]) => [key, turned(inside)])) : value);
  expect(diff(doc, turned(doc) as UserDoc)).toEqual({});
});

it("sends whole items that are new or differ, and no others", () => {
  const added = { ...call, id: randomUUID() };
  const later = { ...set, id: randomUUID() };
  const moved = { ...workout, state: "moved" as const };
  expect(diff(doc, { ...doc, workouts: [moved], calls: [...doc.calls, added], sets: [set, later] })).toEqual({ workouts: [moved], calls: [added], sets: [later] });
});

it("sends what was taken away", () => {
  const { restUntil: _, ...rested } = doc;
  expect(diff(doc, { ...rested, profile: null, consents: {}, devices: [] })).toEqual({
    restUntil: null, profile: null, consents: {}, removedDevices: [device.id],
  });
  const { log: __, ...open } = workout;
  expect(diff(doc, { ...doc, workouts: [open] })).toEqual({ workouts: [open] });
});

it.each<[string, Partial<UserDoc>]>([
  ["workouts", { workouts: [] }], ["sets", { sets: [] }], ["mistakes", { mistakes: [] }], ["calls", { calls: [call] }],
  ["sets", { sets: [{ ...set, reps: 9 }] }], ["kind", { kind: "real" }], ["createdAt", { createdAt: "2026-12-26T01:30:00.001Z" }],
])("refuses a change of %s that would be lost", (part, change) => {
  expect(() => diff(doc, { ...doc, ...change })).toThrow(`cannot save: ${part}`);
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
