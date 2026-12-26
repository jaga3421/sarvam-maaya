import { beforeEach, expect, it, vi } from "vitest";
import {
  closeUnsaved, forgetPerson, hasDropped, hasUnsaved, LEFTOVERS, rememberPerson, reopenUnsaved, REPORTS, SEEN, STOPPED,
} from "@/features/person";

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

const report = (owner: string, hours = 0) => JSON.stringify([{ owner, area: "knee", at: new Date(Date.now() - hours * 3_600_000).toISOString() }]);
/** On the sign-in page, and after sign-in. */
const said = () => [hasUnsaved(), hasDropped()];

it("tells of a kept report only outside, and of a dropped one until it is closed", () => {
  expect(said()).toEqual([false, false]);
  kept.set(REPORTS, report("one"));
  expect(said()).toEqual([true, false]);
  rememberPerson("one");
  expect(said()).toEqual([true, false]);
  rememberPerson("two");
  expect(said()).toEqual([true, true]);
  expect(kept.get("maaya.unsaved")).toBe("1");
  kept.delete(REPORTS);
  closeUnsaved();
  expect(said()).toEqual([false, false]);
  expect(kept.has("maaya.unsaved")).toBe(false);
});

it("says it once about each report", () => {
  kept.set(STOPPED, JSON.stringify([{ owner: "one", workoutId: "w" }]));
  closeUnsaved();
  expect(said()).toEqual([false, false]);
  forgetPerson();
  expect(said()).toEqual([false, false]);
  kept.set(STOPPED, JSON.stringify([{ owner: "one", workoutId: "w" }]));
  closeUnsaved();
  reopenUnsaved();
  expect(said()).toEqual([true, false]);
  forgetPerson();
  expect([...kept.keys()]).toEqual(["maaya.unsaved"]);
  expect(said()).toEqual([true, true]);
});

it("tells the same person of a report that is too old to send", () => {
  kept.set(REPORTS, report("one", 49));
  rememberPerson("one");
  expect(said()).toEqual([true, true]);
});
