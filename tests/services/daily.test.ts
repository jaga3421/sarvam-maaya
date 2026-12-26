import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { memoryRateStore } from "@/adapters/memory/stores";
import { countToday, inToday } from "@/services/daily";

const BEFORE = new Date("2026-12-26T18:29:59.000Z");   // 11:59:59 PM in India
const AFTER = new Date("2026-12-26T18:30:00.000Z");
const DAY = 86_400_000;

beforeEach(() => void vi.useFakeTimers({ now: BEFORE, toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

it("starts again at midnight in India", async () => {
  const rate = memoryRateStore();
  const use = () => countToday(rate, "note", "someone", 1);
  await use();
  await expect(use()).rejects.toMatchObject({ code: "RATE_LIMITED", details: { window: "day" } });
  vi.setSystemTime(AFTER);
  await use();
  await expect(use()).rejects.toMatchObject({ code: "RATE_LIMITED" });
  // Still the same day one second before the next midnight.
  vi.setSystemTime(BEFORE.getTime() + DAY);
  await expect(use()).rejects.toMatchObject({ code: "RATE_LIMITED" });
  vi.setSystemTime(AFTER.getTime() + DAY);
  await use();
});

it("takes a use back from the day it was counted in", async () => {
  const rate = memoryRateStore();
  const yesterday = inToday("someone");
  const { undo } = await countToday(rate, "note", "someone", 5);
  vi.setSystemTime(AFTER);
  await countToday(rate, "note", "someone", 5);
  await undo();
  expect(await rate.count("note", yesterday)).toBe(0);
  expect(await rate.count("note", inToday("someone"))).toBe(1);
});
