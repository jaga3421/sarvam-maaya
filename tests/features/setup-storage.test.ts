import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emptyDraft, PAGE } from "@/features/onboarding/draft";
import { readSaved, writeDone, writeSaved } from "@/features/onboarding/storage";
import { forgetPerson, rememberPerson, SETUP } from "@/features/person";

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  vi.useFakeTimers();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const draft = { ...emptyDraft("Asia/Kolkata"), displayName: "Asha" };
const HOUR = 3_600_000;

it("keeps the draft of the same person for a day", () => {
  rememberPerson("one");
  writeSaved("one", { page: PAGE.body, draft });
  vi.advanceTimersByTime(23 * HOUR);
  rememberPerson("one");
  expect(readSaved("one")).toEqual({ page: PAGE.body, draft });
  vi.advanceTimersByTime(HOUR);
  // Also before the page has cleaned up.
  expect(readSaved("one")).toBeNull();
  rememberPerson("one");
  expect(kept.has(SETUP)).toBe(false);
});

it("drops it when somebody else signs in, or starts as a demo person", () => {
  writeSaved("one", { page: PAGE.body, draft });
  rememberPerson("two");
  expect(kept.has(SETUP)).toBe(false);
  // A page of the one before is still open.
  writeSaved("one", { page: PAGE.body, draft });
  expect(kept.has(SETUP)).toBe(false);
  writeSaved("two", { page: PAGE.body, draft });
  forgetPerson();
  expect(kept.has(SETUP)).toBe(false);
});

it("drops one without a person or a time, and a damaged one, and keeps the mark of a finished one", () => {
  for (const value of ['{"userId":"one","draft":{}}', '{"owner":"one","draft":{}}', "{"]) {
    kept.set(SETUP, value);
    rememberPerson("one");
    expect(kept.has(SETUP), value).toBe(false);
  }
  writeDone("one");
  rememberPerson("one");
  expect(readSaved("one")).toBe("done");
});
