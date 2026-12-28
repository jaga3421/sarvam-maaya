import { expect, it } from "vitest";
import type { HomeView, WorkoutCard } from "@/contracts/calls";
import type { DayMark } from "@/domain/progress";
import { aboutNothing, aboutToday, dayOf, readSuggestion, sayMoved, shortDay, splitWhen, timeOf, untilStart } from "@/features/home/words";

const TZ = "Asia/Kolkata";
const workout: WorkoutCard = {
  id: "w", date: "2026-12-26", startAt: "2026-12-26T13:30:00.000Z", when: "today at 7:00 PM", state: "planned", type: "yoga", moves: [],
};
function home(serverNow: string, next: Partial<WorkoutCard> | null = {}, mark: DayMark = "planned"): HomeView {
  return {
    serverNow, timeZone: TZ, displayName: "Asha", demo: true, next: next && { ...workout, ...next }, upcoming: [],
    streak: { current: 0, best: 0 }, week: { done: 0, goal: 4, days: [{ date: "2026-12-26", mark }] },
    days: [], callTimes: { before: null, after: null }, tourSeen: false,
    plan: { today: { date: "2026-12-26", mark, workout: null }, tomorrow: { date: "2026-12-27", mark: "none", workout: null } },
    insight: { text: "", trend: "none" }, toConfirm: null, restUntil: null, hasInjury: false, missedCall: null, activeCall: null, pushReady: false, callsConsent: false,
  };
}

it("reads days and times in the person's own zone", () => {
  expect(dayOf("2026-12-25T18:29:00.000Z", TZ)).toBe("2026-12-25");
  expect(dayOf("2026-12-25T18:30:00.000Z", TZ)).toBe("2026-12-26");
  expect(timeOf("2026-12-25T18:35:00.000Z", TZ)).toBe("00:05");
  expect(shortDay("2026-12-28")).toBe("Mon 28 Dec");
  expect(splitWhen("Tuesday 29 December at 7:00 PM")).toEqual({ day: "Tuesday 29 December", clock: "7:00", half: "PM" });
});

it.each([
  ["2026-12-26T10:10:00.000Z", {}, "In 3 hours 20 min"],
  ["2026-12-26T12:30:00.000Z", {}, "In 1 hour"],
  ["2026-12-26T13:29:30.000Z", {}, "In 1 min"],
  ["2026-12-26T13:30:00.000Z", {}, "Ready when you are"],
  ["2026-12-26T10:10:00.000Z", { state: "in_progress" as const }, "Started"],
  ["2026-12-25T10:10:00.000Z", {}, null],
])("at %s it says how long until the start", (now, next, text) => expect(untilStart(home(now, next))).toBe(text));

it("explains today when the next workout is on another day", () => {
  const now = "2026-12-26T10:10:00.000Z";
  const later = { date: "2026-12-27" };
  expect(aboutToday(home(now, later, "done"))).toBe("Today’s workout is done. Nice work.");
  expect(aboutToday(home(now, later, "stopped"))).toBe("You stopped early today, and that was the right thing to do.");
  expect(aboutToday(home(now, later, "skipped"))).toBe("No workout today. Here is your next one.");
  expect(aboutToday(home(now, later, "rest"))).toBe("Today is a rest day.");
  expect(aboutToday(home(now, later, "none"))).toBeNull();
  expect(aboutToday(home(now))).toBeNull();
  expect(aboutToday(home(now, null, "done"))).toBeNull();
});

it("says why nothing is planned, and rest after an urgent report before all else", () => {
  const empty = home("2026-12-26T10:10:00.000Z", null);
  const restUntil = "tomorrow at 3:00 PM";
  expect(aboutNothing(empty)).toBe("Nothing planned for the next days.");
  expect(aboutNothing({ ...empty, hasInjury: true })).toBe("Rest until your injury is cleared.");
  expect(aboutNothing({ ...empty, hasInjury: true, restUntil })).toBe("You are resting until tomorrow at 3:00 PM.");
  expect(aboutToday({ ...home(empty.serverNow, { date: "2026-12-28" }, "skipped"), restUntil })).toBe("You are resting until tomorrow at 3:00 PM.");
});

it("says which workout made room, by the day it was on", () => {
  const result = { workoutId: "w", state: "planned" as const, startAt: "2026-12-29T13:30:00.000Z", when: "tomorrow at 7:00 PM" };
  expect(sayMoved(result, TZ)).toBe("Your workout is now tomorrow at 7:00 PM.");
  expect(sayMoved({ ...result, shifted: { workoutId: "x", when: "Monday 4 January at 7:00 PM" } }, TZ)).toBe(
    "Your workout is now tomorrow at 7:00 PM. Tuesday’s workout moved to Monday 4 January.",
  );
  expect(sayMoved({ ...result, dropped: { workoutId: "x", when: "tomorrow at 6:00 PM" } }, TZ)).toBe(
    "Your workout is now tomorrow at 7:00 PM. No other day was free for Tuesday’s workout, so that one is skipped.",
  );
});

it("reads the server's suggestion back into a decision", () => {
  const to = (text: unknown) => readSuggestion(text)?.to;
  expect(to("today at 4:00 PM")).toEqual({ day: "today", time: "16:00" });
  expect(to("tomorrow at 7:05 AM")).toEqual({ day: "tomorrow", time: "07:05" });
  expect(to("tomorrow at 12:30 AM")).toEqual({ day: "tomorrow", time: "00:30" });
  expect(to("today at 12:00 PM")).toEqual({ day: "today", time: "12:00" });
  expect(to("Tuesday 29 December at 7:00 PM")).toBeUndefined();
  expect(to(undefined)).toBeUndefined();
});
