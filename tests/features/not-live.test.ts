import { expect, it } from "vitest";
import { sayNotLive } from "@/features/live/not-live";

const REASONS = ["daily", "app_day", "build", "live", "off", "failed", "mic", undefined] as const;

it("every scripted call says that it does not listen, in one sentence", () => {
  for (const reason of REASONS) {
    const { text } = sayNotLive(reason);
    expect(text).toMatch(/cannot hear you|No microphone/);
    expect(text).toMatch(/tap your answers/);
    expect(text.match(/\./g)).toHaveLength(1);
  }
  // Each limit has a reason of its own.
  expect(new Set(["daily", "app_day", "build", "live", "failed"].map((reason) => sayNotLive(reason as "daily").text)).size).toBe(5);
});

it("offers another try only where it can help", () => {
  expect(REASONS.map((reason) => sayNotLive(reason).again !== null)).toEqual([false, false, false, true, true, true, true, false]);
});
