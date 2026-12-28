import { expect, it } from "vitest";
import type { HomeView, WorkoutCard } from "@/contracts/calls";
import type { Profile } from "@/domain/types";
import { daysOf } from "@/features/plan/days";

const profile = { restDays: [7], workoutTime: "19:00" } as unknown as Profile;
const card = (date: string, more: Partial<WorkoutCard> = {}): WorkoutCard =>
  ({ id: date, date, startAt: `${date}T13:30:00Z`, when: "today at 7:00 PM", state: "planned", type: "yoga", moves: [{ name: "Plank", target: "2 × 20 s" }], ...more });
/** Monday 28 December, 10:00 in India. */
const home = (today: HomeView["plan"]["today"], cards: WorkoutCard[]): HomeView => ({
  serverNow: "2026-12-28T04:30:00Z", timeZone: "Asia/Kolkata", next: cards[0] ?? null, upcoming: cards.slice(1), plan: { today },
}) as unknown as HomeView;
const day = (mark: string, workout: WorkoutCard | null) => ({ date: "2026-12-28", mark, workout }) as HomeView["plan"]["today"];

it("shows seven days with their moves, and the rest day", () => {
  const today = card("2026-12-28", { type: "calisthenics" });
  const days = daysOf({ profile, home: home(day("planned", today), [today, card("2026-12-30", { name: "Abs day" })]) });
  expect(days.map(({ about }) => about)).toEqual(["Strength", "No workout", "Abs day", "No workout", "No workout", "No workout", "Rest day"]);
  expect(days[0]).toEqual({ date: "2026-12-28", name: "Today, 28 December", about: "Strength", clock: "7:00 PM", note: null, moves: today.moves });
  expect(days[1]).toMatchObject({ name: "Tomorrow, 29 December", note: null, moves: [] });
});

it("shows a workout of today that is over, without the moves after pain", () => {
  const done = card("2026-12-28", { state: "done" });
  const later = [card("2026-12-29")];
  expect(daysOf({ profile, home: home(day("done", done), later) })[0]).toMatchObject({ about: "Yoga", clock: null, note: "Done", moves: done.moves });
  expect(daysOf({ profile, home: home(day("stopped", done), later) })[0]).toMatchObject({ note: "Stopped early", moves: [] });
  expect(daysOf({ profile, home: home(day("skipped", card("2026-12-28", { state: "skipped" })), later) })[0])
    .toMatchObject({ about: "No workout", note: "No workout today. That is okay.", moves: [] });
});

it("says nothing about a reason on a day when nothing at all is planned", () => {
  expect(daysOf({ profile, home: home(day("none", null), []) }).slice(0, 6).every(({ about, note }) => about === "No workout" && note === null)).toBe(true);
});
