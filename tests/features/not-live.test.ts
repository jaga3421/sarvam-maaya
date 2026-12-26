import { expect, it } from "vitest";
import { sayNotLive } from "@/features/live/not-live";

const REASONS = ["daily", "app_day", "build", "live", "off", "failed", "mic", undefined] as const;

it.each([["en", /cannot hear you|No microphone/, /tap your answers/], ["ta", /கேட்காது|Microphone இல்ல/, /tap பண்ணுங்க/], ["hi", /सुन नहीं|Microphone नहीं/, /tap कीजिए/]] as const)(
  "in %s every scripted call says that it does not listen, in one sentence", (language, isDeaf, tap) => {
    for (const reason of REASONS) {
      const { lang, text } = sayNotLive(reason, language);
      expect(lang).toBe(language);
      expect(text).toMatch(isDeaf);
      expect(text).toMatch(tap);
      expect(text.match(/[.।]/g)).toHaveLength(1);
    }
    // Each limit has a reason of its own.
    expect(new Set(["daily", "app_day", "build", "live", "failed"].map((reason) => sayNotLive(reason as "daily", language).text)).size).toBe(5);
  });

it("offers another try only where it can help, and speaks English to everybody else", () => {
  expect(REASONS.map((reason) => sayNotLive(reason, "en").again !== null)).toEqual([false, false, false, true, true, true, true, false]);
  expect(sayNotLive("daily", "bn")).toEqual(sayNotLive("daily", "en"));
});
