import { describe, expect, it } from "vitest";
import type { DayPlan, DayTile, HomeView } from "@/contracts/calls";
import type { DayMark } from "@/domain/progress";
import type { WorkoutState } from "@/domain/types";
import { aboutDay, dayTitle, kindWords, logAddress, planOf, tileLabel } from "@/features/home/kind-words";

const TODAY = "2026-12-28";
const marks = (...list: DayMark[]) => list.map((mark) => ({ mark }));
const tile = (mark: DayMark, changes: Partial<DayTile> = {}): DayTile => ({ date: "2026-12-27", mark, type: "calisthenics", ...changes });
const plan = (mark: DayMark, state?: WorkoutState, count = 2, name?: string): DayPlan => ({
  date: TODAY, mark, workout: state ? {
    id: "w", date: TODAY, startAt: "2026-12-28T13:30:00.000Z", when: "today at 7:00 PM", state, type: "resistance", ...(name && { name }),
    moves: Array.from({ length: count }, (_, index) => ({ name: `Move ${index + 1}`, target: "2 × 10" })),
  } : null,
});

it.each([
  [0, marks("done", "skipped", "planned"), "Today is a new start."],
  [0, marks("skipped", "rest", "planned"), "Today is a new start."],
  [0, marks("skipped", "none", "none", "planned"), "Your first day counts the most."],
  [0, [], "Your first day counts the most."],
  [1, marks("skipped", "done", "planned"), "Good start. Keep going."], [2, [], "Good start. Keep going."],
  [1, marks("stopped", "planned"), "Rest well. Your health comes first."], [8, marks("done", "stopped", "rest"), "Rest well. Your health comes first."],
  [2, marks("stopped", "done", "planned"), "Good start. Keep going."],
  [3, [], "You are building a habit."], [6, [], "You are building a habit."],
  [7, [], "Wow. This is who you are now."], [40, [], "Wow. This is who you are now."],
])("a streak of %i after %j says %s", (current, days, words) => expect(kindWords(current, days)).toBe(words));

it("asks for rest after a report that closed a workout before it began, and never says that it was stopped", () => {
  expect(kindWords(8, [...marks("done"), { mark: "none", isHurt: true }])).toBe("Rest well. Your health comes first.");
  expect(kindWords(1, [{ mark: "none", isHurt: true }, ...marks("done")])).toBe("Good start. Keep going.");
  const closed = tile("none", { isHurt: true });
  expect([tileLabel(closed, TODAY), aboutDay(closed, TODAY)].join()).not.toMatch(/stopped/);
});

it("each tile has words of its own", () => {
  const label = (mark: DayMark, changes?: Partial<DayTile>) => tileLabel(tile(mark, changes), TODAY);
  expect(label("done")).toBe("Sunday 27: done, Body strength");
  expect(label("stopped", { type: "yoga" })).toBe("Sunday 27: stopped early, Yoga");
  expect(label("skipped", { type: "resistance" })).toBe("Sunday 27: missed, Weights");
  expect(label("skipped", { date: TODAY })).toBe("Monday 28: today, skipped, Body strength");
  expect(label("planned")).toBe("Sunday 27: not logged yet, Body strength");
  expect(label("planned", { date: TODAY, name: "Push day" })).toBe("Monday 28: today, planned, Push day");
  expect(label("done", { date: TODAY })).toBe("Monday 28: today, done, Body strength");
  expect(label("rest", { type: undefined })).toBe("Sunday 27: rest day");
  expect(label("none", { type: undefined, date: "2026-12-01" })).toBe("Tuesday 1: no workout");
});

it("the sheet of a day says what happened, without blame and without praise after pain", () => {
  expect(dayTitle("2026-12-27")).toBe("Sunday 27 December");
  const about = (mark: DayMark, changes?: Partial<DayTile>) => aboutDay(tile(mark, changes), TODAY);
  expect(about("done", { did: [{ name: "Squats", amounts: "2 sets of 8" }] })).toBe("Done. Nice work.");
  expect(about("done")).toBe("Done. Nice work. No sets are saved for this day.");
  expect(about("done", { leftOut: true })).toBe("Done. Nice work. Leaving out the move that hurt was the right thing to do.");
  expect(about("done", { did: [{ name: "Squats", amounts: "1 set of 8" }], partly: { done: 1, of: 4 } })).toBe("You did 1 of 4 moves. That counts.");
  expect(about("stopped")).toBe("You stopped early, and that was the right thing to do.");
  expect(about("skipped")).toBe("You missed this one. That happens.");
  expect(about("skipped", { date: TODAY })).toBe("No workout today. That is okay.");
  expect([about("planned"), about("planned", { date: TODAY })]).toEqual(["Not logged yet.", "This one is still to come."]);
  expect([about("rest"), about("none")]).toEqual(["Rest day.", "No workout on this day."]);
});

describe("where a workout is logged", () => {
  const address = (today: DayPlan, changes: Partial<HomeView> = {}) =>
    logAddress({ plan: { today, tomorrow: plan("none") }, toConfirm: null, restUntil: null, ...changes });
  const toConfirm = { id: "y", hasSets: false };
  it("is today while its workout is open", () => {
    for (const state of ["planned", "confirmed", "in_progress"] as const) expect(address(plan("planned", state), { toConfirm })).toBe("/app/talk?log=today");
  });
  it("else yesterday, when that one is open", () => {
    expect(address(plan("done", "done"), { toConfirm })).toBe("/app/talk?log=yesterday");
    expect(address(plan("rest"), { toConfirm })).toBe("/app/talk?log=yesterday");
  });
  it("else nowhere", () => {
    expect([address(plan("done", "done")), address(plan("skipped", "skipped")), address(plan("rest"))]).toEqual([null, null, null]);
    expect(address(plan("planned", "planned"), { restUntil: "tomorrow at 3:00 PM" })).toBeNull();
  });
});

it("the plan of a day shows at most five moves", () => {
  expect(planOf(plan("planned", "planned", 7))).toMatchObject({ title: "Weights", more: 2, moves: { length: 5 } });
  expect(planOf(plan("planned", "planned", 5, "Push day"))).toMatchObject({ title: "Push day", more: 0, moves: { length: 5 } });
  expect(planOf(plan("done", "done"))).toMatchObject({ note: "Done", moves: { length: 2 } });
  expect(planOf(plan("stopped", "done"))).toEqual({ title: "Weights", note: "Stopped early", moves: [], more: 0 });
  // Stopped before anything was logged.
  expect(planOf(plan("stopped", "skipped"))).toEqual({ title: "Weights", note: "Stopped early", moves: [], more: 0 });
  expect(planOf(plan("none", "skipped"))).toEqual({ title: "No workout", moves: [], more: 0 });
  expect(planOf(plan("rest"))).toEqual({ title: "Rest day", moves: [], more: 0 });
  expect([planOf(plan("none")).title, planOf(plan("skipped", "skipped")).title]).toEqual(["No workout", "No workout"]);
});
