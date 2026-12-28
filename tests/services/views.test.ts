import { describe, expect, it } from "vitest";
import { fillPlan } from "@/domain/plan";
import { addDays, toInstant } from "@/domain/time";
import type { Call, UserDoc, Workout } from "@/domain/types";
import { homeView, workoutView } from "@/services/views";
import { ctxAt, docOf, injury, NOW, profileOf, workoutOn } from "../domain/build";

it("the page of a workout explains the push-up of this person", () => {
  const pushUp = (changes: Parameters<typeof profileOf>[0]) => {
    const doc = fillPlan(docOf(profileOf(changes)), ctxAt());
    const { id } = doc.workouts.find(({ type }) => type === "calisthenics")!;
    return workoutView(doc, id, NOW).items[0]!;
  };
  expect(pushUp({})).toMatchObject({ name: "Knee push-up", steps: [expect.stringMatching(/^Knees on the floor/), expect.any(String), expect.any(String)] });
  expect(pushUp({ injuries: [injury("knee")] })).toMatchObject({ name: "Wall push-up", steps: [expect.stringMatching(/^Face a wall/), expect.any(String), expect.any(String)] });
});

const TODAY = "2026-12-26";
const at = (time: string, date = TODAY) => toInstant(date, time, "Asia/Kolkata");
const log: Workout["log"] = {
  entries: [{ exerciseId: "push_up", variant: "knee", sets: [{ reps: 10 }, { reps: 8 }] }, { exerciseId: "plank", sets: [] }],
  felt: "hard", source: "typed", confirmedAt: NOW,
};

describe("the days on the home page", () => {
  it("tell what was done on each", () => {
    const { days, plan } = homeView(docOf(profileOf({ injuries: [{ ...injury("knee"), source: "log", since: "2026-12-23" }] }), { workouts: [
      workoutOn("a", "2026-12-21", { state: "done", log }), workoutOn("b", "2026-12-22", { state: "done" }),
      workoutOn("c", "2026-12-23", { state: "done", log }), workoutOn("d", "2026-12-24", { state: "moved" }),
      workoutOn("e", "2026-12-25", { state: "skipped", reason: "day_passed", type: "yoga" }),
      workoutOn("f", TODAY, { state: "done", log }), workoutOn("g", TODAY, { state: "skipped", type: "yoga" }),
    ] }), NOW);
    const did = [{ name: "Knee push-ups", amounts: "2 sets: 10 and 8 reps" }];
    expect(days).toEqual([
      { date: "2026-12-20", mark: "none" },
      { date: "2026-12-21", mark: "done", type: "calisthenics", did, felt: "hard" },
      { date: "2026-12-22", mark: "done", type: "calisthenics" },
      // Pain ended it, so nothing about its moves.
      { date: "2026-12-23", mark: "stopped", type: "calisthenics", felt: "hard" },
      { date: "2026-12-24", mark: "none" },
      { date: "2026-12-25", mark: "skipped", type: "yoga" },
      { date: TODAY, mark: "done", type: "calisthenics", did, felt: "hard" },
    ]);
    expect(plan).toMatchObject({ today: { date: TODAY, mark: "done", workout: { id: "f", state: "done" } }, tomorrow: { date: "2026-12-27", mark: "rest", workout: null } });
  });
  it("use the names of the person's own plan", () => {
    const doc = docOf(profileOf(), {
      ownPlan: { since: TODAY, days: [{ name: "Push day", items: [{ exerciseId: "push_up", sets: 2, reps: 10 }] }] }, workouts: [workoutOn("a", TODAY, { ownDay: 0 })],
    });
    expect(homeView(doc, NOW)).toMatchObject({ days: { 6: { mark: "planned", name: "Push day" } }, plan: { today: { workout: { name: "Push day", isOwn: true } } } });
  });
});

describe("the call times on the home page", () => {
  const callOf = (kind: Call["kind"], state: Call["state"], dueAt: string, changes: Partial<Call> = {}): Call =>
    ({ id: `${kind}-${state}`, workoutId: "a", kind, state, dueAt, attempt: 1, origin: "plan", events: [], ...changes });
  const timesOf = (now: string, workout: Partial<Workout> = {}, calls: Call[] = [], changes: Partial<UserDoc> = {}) => {
    const { before, after } = homeView(docOf(profileOf({ callTime: "18:30" }), { workouts: [workoutOn("a", TODAY, workout)], calls, ...changes }), now).callTimes;
    return [before, after].map((time) => time && `${time.clock} ${time.state}`);
  };
  const [first, second] = [callOf("pre_workout", "scheduled", at("18:30")), callOf("post_workout", "scheduled", at("20:00"))];
  it("are what would be planned, without a yes to calls", () => {
    const quiet = { consents: {} };
    expect(timesOf(NOW, {}, [], quiet)).toEqual(["6:30 PM planned", "8:00 PM planned"]);
    expect(timesOf(at("18:40"), {}, [], quiet)).toEqual(["6:30 PM over", "8:00 PM planned"]);
    expect(timesOf(at("17:00"), { state: "done" }, [], quiet)).toEqual(["6:30 PM over", "8:00 PM over"]);
  });
  it("are not there without a workout today, or when it is skipped", () => {
    expect(timesOf(NOW, { state: "skipped" })).toEqual([null, null]);
    expect(timesOf(NOW, { date: addDays(TODAY, 1), startAt: at("19:00", "2026-12-27") })).toEqual([null, null]);
  });
  it("follow the planned calls, also one that was put off", () => {
    expect(timesOf(NOW, {}, [first, second])).toEqual(["6:30 PM planned", "8:00 PM planned"]);
    expect(timesOf(at("18:35"), {}, [callOf("pre_workout", "moved", at("18:30")), callOf("pre_workout", "scheduled", at("19:01"), { origin: "later" }), second]))
      .toEqual(["7:01 PM planned", "8:00 PM planned"]);
  });
  it("say which call took place", () => {
    expect(timesOf(at("18:35"), {}, [callOf("pre_workout", "completed", at("18:30")), second])).toEqual(["6:30 PM done", "8:00 PM planned"]);
    expect(timesOf(at("21:00"), { state: "done" }, [callOf("post_workout", "completed", at("19:40"))])).toEqual(["6:30 PM over", "7:40 PM done"]);
  });
  it.each(["scheduled", "ringing", "in_call"] as const)("keep the time of a call that is due and %s", (state) => {
    const call = callOf("post_workout", state, at("19:20"));
    expect(timesOf(at("19:22"), { state: "done" }, [call])).toEqual(["6:30 PM over", "7:20 PM planned"]);
    // The one that runs comes before one that waits.
    expect(timesOf(at("19:22"), {}, [call, ...(state === "scheduled" ? [] : [second])])[1]).toBe("7:20 PM planned");
  });
  it("promise no call that nobody has planned", () => {
    expect(timesOf(NOW)).toEqual(["6:30 PM over", "8:00 PM over"]);
    const missed = [callOf("pre_workout", "missed", at("09:00"), { origin: "manual" }), callOf("post_workout", "missed", at("09:30"), { origin: "manual" })];
    expect(timesOf(at("10:00"), {}, missed)).toEqual(["9:00 AM over", "9:30 AM over"]);
    // The last one counts: "Later" was missed too.
    expect(timesOf(at("19:30"), {}, [callOf("pre_workout", "missed", at("18:30")), callOf("pre_workout", "missed", at("19:01"), { id: "later", origin: "later" }), second]))
      .toEqual(["7:01 PM over", "8:00 PM planned"]);
    // Cancelled by a rest, or by a workout that was logged early.
    expect(timesOf(NOW, {}, [first, second].map((call) => ({ ...call, state: "cancelled" as const })))).toEqual(["6:30 PM over", "8:00 PM over"]);
  });
  it("do not count a call of yesterday that moved the workout to today", () => {
    const workouts = [workoutOn("old", "2026-12-25", { state: "moved" }), workoutOn("a", TODAY, { movedFrom: "old" })];
    for (const state of ["completed", "missed"] as const) {
      const call = callOf("pre_workout", state, at("17:15", "2026-12-25"), { workoutId: "old" });
      expect(timesOf(NOW, {}, [call, first, second], { workouts })).toEqual(["6:30 PM planned", "8:00 PM planned"]);
      expect(timesOf(NOW, {}, [call], { workouts })).toEqual(["6:30 PM over", "8:00 PM over"]);
    }
  });
});
