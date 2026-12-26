import { beforeEach, expect, it, vi } from "vitest";
import { LEFTOVERS, rememberPerson, REPORTS, SEEN } from "@/features/person";

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key),
  });
});

it("cleans up for another person, and not for the same one or the first one", () => {
  const visit = (owner: string) => {
    kept.set(SEEN, "call").set(REPORTS, "[]");
    rememberPerson(owner);
    return [kept.has(LEFTOVERS), kept.has(SEEN), kept.has(REPORTS)];
  };
  expect(visit("one")).toEqual([false, true, true]);
  expect(visit("one")).toEqual([false, true, true]);
  // The reports name their person, and unsent.ts drops them by that.
  expect(visit("two")).toEqual([true, false, true]);
});
