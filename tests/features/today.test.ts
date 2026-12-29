import { describe, expect, it } from "vitest";
import type { CallCard, CallTime, HomeView, WorkoutCard } from "@/contracts/calls";
import type { DayMark } from "@/domain/progress";
import { stateOf, todayWords } from "@/features/home/today";

const NOW = "2026-12-26T10:30:00.000Z"; // 4 PM in India
const workout: WorkoutCard = {
  id: "w", date: "2026-12-26", startAt: "2026-12-26T13:30:00.000Z", when: "today at 7:00 PM", state: "planned", type: "calisthenics", moves: [],
};
const tomorrow: WorkoutCard = { ...workout, id: "x", date: "2026-12-27", when: "tomorrow at 7:00 PM", type: "yoga" };
const time = (clock: string, state: CallTime["state"], at = "2026-12-26T13:00:00.000Z"): CallTime => ({ at, clock, state });
const base: HomeView = {
  serverNow: NOW, timeZone: "Asia/Kolkata", displayName: "Asha", demo: true, next: workout, upcoming: [], howTo: { moves: {} },
  streak: { current: 0, best: 0 }, week: { done: 0, goal: 4, days: [] }, days: [], past: [],
  callTimes: { before: time("6:30 PM", "planned"), after: time("8:00 PM", "planned", "2026-12-26T14:30:00.000Z") }, tourSeen: false,
  plan: { today: { date: "2026-12-26", mark: "planned", workout }, tomorrow: { date: "2026-12-27", mark: "planned", workout: tomorrow } },
  insight: { text: "", trend: "none" }, toConfirm: null, restUntil: null, hasInjury: false, missedCall: null, activeCall: null, pushReady: false, callsConsent: true,
};
const over = (mark: DayMark, change: Partial<HomeView> = {}): HomeView =>
  ({ ...base, next: tomorrow, plan: { ...base.plan, today: { date: "2026-12-26", mark, workout: null } }, ...change });
const ring = (state: CallCard["state"]): CallCard => ({ id: "c", kind: "pre_workout", state, workout });

describe("what the card of today shows", () => {
  it("rings before all else, and only while it rings", () => {
    const home = { ...base, activeCall: ring("ringing"), restUntil: "tomorrow at 3:00 PM" };
    expect(stateOf(home)).toBe("ringing");
    expect(todayWords(home)).toEqual({ title: "Maaya is calling", lines: [] });
    expect(stateOf({ ...base, activeCall: ring("in_call") })).toBe("ahead");
  });

  it("rests after an urgent report, and says nothing about training", () => {
    const home = { ...base, restUntil: "tomorrow at 3:00 PM", missedCall: "today at 3:00 PM" };
    expect(stateOf(home)).toBe("resting");
    expect(todayWords(home)).toEqual({ title: "Time to rest", lines: ["You are resting until tomorrow at 3:00 PM."] });
  });

  it("shows the workout ahead with its call", () => {
    expect(stateOf(base)).toBe("ahead");
    expect(todayWords(base)).toEqual({ title: "Today’s workout: 7:00 PM", lines: ["Call with Maaya: 6:30 PM", "Body strength · In 3 hours"] });
    const own = { ...base, next: { ...workout, name: "Push day", isOwn: true as const } };
    expect(todayWords(own).lines[1]).toBe("Push day · your own plan · In 3 hours");
  });

  it("follows the rules of today for a workout from before today", () =>
    expect(stateOf({ ...base, next: { ...workout, date: "2026-12-25", when: "yesterday at 11:50 PM" } })).toBe("ahead"));

  it.each([
    [time("6:30 PM", "done"), "You talked at 6:30 PM."],
    // It is 4 PM: a call that is over can have its time still ahead, and nobody has missed it.
    [time("6:30 PM", "over"), "No call is planned before it."],
  ])("says what became of the call before: %o", (before, line) =>
    expect(todayWords({ ...base, callTimes: { ...base.callTimes, before } }).lines[0]).toBe(line));

  it("promises no call without the consent", () => {
    for (const home of [{ ...base, callsConsent: false }, over("done", { callsConsent: false })]) {
      expect(todayWords(home).lines.join(" ")).not.toMatch(/call/i);
    }
  });

  it("names a call that nobody answered, but not while another one runs", () => {
    const home = { ...base, missedCall: "today at 3:30 PM" };
    expect(stateOf(home)).toBe("ahead");
    expect(todayWords(home).lines).toContain("Maaya called you today at 3:30 PM.");
    expect(todayWords({ ...home, activeCall: ring("in_call") }).lines.join()).not.toContain("called you");
  });

  it("goes on with a workout that has begun", () => {
    const home = { ...base, next: { ...workout, state: "in_progress" as const } };
    expect(stateOf(home)).toBe("started");
    expect(todayWords(home)).toEqual({ title: "You are in your workout", lines: ["Body strength"] });
  });

  it("is glad about a day that is done, with the call after it", () => {
    expect(stateOf(over("done"))).toBe("done");
    expect(todayWords(over("done"))).toEqual({
      title: "Done for today. Nice work.", lines: ["Maaya calls you at 8:00 PM.", "Your next workout: tomorrow at 7:00 PM."],
    });
    const due = over("done", { next: null, callTimes: { before: null, after: time("4:00 PM", "planned", NOW) } });
    expect(todayWords(due).lines).toEqual(["Maaya calls you soon."]);
  });

  it.each([
    ["stopped", "early", "You stopped early today"], ["skipped", "free", "No workout today"], ["none", "free", "No workout today"], ["rest", "rest", "Rest day"],
  ] as const)("on a day marked %s it names the next workout", (mark, state, title) => {
    expect(stateOf(over(mark))).toBe(state);
    expect(todayWords(over(mark))).toMatchObject({ title });
    expect(todayWords(over(mark)).lines.at(-1)).toBe("Your next workout: tomorrow at 7:00 PM.");
  });

  it("says why nothing is planned", () => {
    expect(stateOf(over("rest", { next: null }))).toBe("nothing");
    expect(todayWords(over("none", { next: null, hasInjury: true }))).toEqual({ title: "Nothing planned", lines: ["Rest until your injury is cleared."] });
  });
});
