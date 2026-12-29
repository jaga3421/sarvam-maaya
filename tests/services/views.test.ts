import { describe, expect, it } from "vitest";
import { fillPlan, startWorkout } from "@/domain/plan";
import { reportPain } from "@/domain/safety";
import { applyDecision } from "@/domain/schedule";
import { addDays, toInstant } from "@/domain/time";
import type { Call, UserDoc, Workout } from "@/domain/types";
import { planOf } from "@/features/home/kind-words";
import { todayWords } from "@/features/home/today";
import { daysOf } from "@/features/plan/days";
import { homeView, workoutView } from "@/services/views";
import { ctxAt, docOf, injury, NOW, profileOf, pushUps, workoutOn } from "../domain/build";

it("the page of a workout explains the push-up of this person", () => {
  const pushUp = (changes: Parameters<typeof profileOf>[0]) => {
    const doc = fillPlan(docOf(profileOf(changes)), ctxAt());
    const { id } = doc.workouts.find(({ type }) => type === "calisthenics")!;
    return workoutView(doc, id, NOW).items[0]!;
  };
  expect(pushUp({})).toMatchObject({ name: "Knee push-up", steps: [expect.stringMatching(/^Knees on the floor/), expect.any(String), expect.any(String)] });
  expect(pushUp({ injuries: [injury("knee")] })).toMatchObject({ name: "Wall push-up", steps: [expect.stringMatching(/^Face a wall/), expect.any(String), expect.any(String)] });
});

it("home knows how to do every move it names, also in the language of the person", () => {
  for (const code of ["en", "ta", "bn"] as const) {
    const home = homeView(fillPlan(docOf(profileOf({ language: { code, mix: false } })), ctxAt()), NOW);
    const cards = [home.next!, ...home.upcoming];
    for (const { name } of cards.flatMap(({ moves }) => moves)) {
      const move = home.howTo.moves[name]!;
      expect(move.steps.length, name).toBeGreaterThan(1);
      expect(move.cue, name).not.toBe("");
      expect(!!move.own, `${name} in ${code}`).toBe(code === "ta");
    }
    expect(home.howTo.ownLanguage?.code).toBe(code === "ta" ? "ta" : undefined);
  }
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
      { date: "2026-12-21", mark: "done", type: "calisthenics", did, felt: "hard", partly: { done: 1, of: 2 } },
      { date: "2026-12-22", mark: "done", type: "calisthenics" },
      { date: "2026-12-23", mark: "stopped", type: "calisthenics", did, felt: "hard" },
      { date: "2026-12-24", mark: "none" },
      { date: "2026-12-25", mark: "skipped", type: "yoga" },
      { date: TODAY, mark: "done", type: "calisthenics", did, felt: "hard", partly: { done: 1, of: 2 } },
    ]);
    expect(plan).toMatchObject({ today: { date: TODAY, mark: "done", workout: { id: "f", state: "done" } }, tomorrow: { date: "2026-12-27", mark: "rest", workout: null } });
  });
  it("show kg and the note, and the sets of a workout that was stopped before its log", () => {
    const sets = ([[8, 6], [10, 6], [8, undefined]] as const).map(([reps, weightKg]) => pushUps("b", reps, {}, { exerciseId: "curl", variant: undefined, ...(weightKg && { weightKg }) }));
    const home = homeView(docOf(profileOf({ injuries: [{ ...injury("knee"), source: "set", since: TODAY }] }), { sets, workouts: [
      workoutOn("a", "2026-12-25", { state: "done", log: { ...log, note: "Slept badly", entries: [{ exerciseId: "goblet_squat", sets: [{ reps: 10, weightKg: 8 }, { reps: 10, weightKg: 8 }] }] } }),
      workoutOn("b", TODAY, { state: "skipped", reason: "pain", doneAt: NOW }),
    ] }), NOW);
    expect(home.days[5]).toMatchObject({ did: [{ name: "Goblet squats", amounts: "2 sets of 10 with 8 kg" }], note: "Slept badly" });
    const did = [{ name: "Curls", amounts: "3 sets: 8, 10 and 8 reps with 6, 6 and 0 kg" }];
    expect(home.days[6]).toMatchObject({ mark: "stopped", did });
    expect(planOf(home.plan.today).moves).toEqual([{ name: "Curls", target: did[0]!.amounts }]);
    expect(daysOf({ profile: profileOf(), home })[0]).toMatchObject({ note: "Stopped early", moves: [{ name: "Curls" }] });
  });
  it("say how much was done when it was not all, and show only that", () => {
    const items = ["squat", "push_up", "plank", "glute_bridge"].map((exerciseId) => ({ exerciseId, sets: 2, eachSide: false, reps: 10 }));
    const [squats, ...others] = items.map(({ exerciseId }) => ({ exerciseId, sets: [{ reps: 10 }, { reps: 10 }] }));
    const homeOf = (entries: NonNullable<Workout["log"]>["entries"], changes: Partial<Workout> = {}, injuries = profileOf().injuries) => homeView(docOf(profileOf({ injuries }), { workouts: [
      workoutOn("a", TODAY, { state: "done", items, log: { ...log, entries }, ...changes }),
    ] }), NOW);
    const home = homeOf([squats!]);
    expect(home.plan.today).toMatchObject({ mark: "done", partly: { done: 1, of: 4 } });
    expect(home.days[6]).toMatchObject({ mark: "done", partly: { done: 1, of: 4 } });
    expect(home.streak.current).toBe(1);
    expect(todayWords(home).title).toBe("You did 1 of 4 moves. That counts.");
    expect(planOf(home.plan.today).moves).toEqual([{ name: "Squats", target: "2 sets of 10" }]);
    expect(daysOf({ profile: profileOf(), home })[0]!.moves).toHaveLength(1);
    // All of it, and a workout that pain ended, have words of their own.
    expect(homeOf([squats!, ...others]).plan.today.partly).toBeUndefined();
    const hurt = homeOf([squats!], {}, [{ ...injury("wrist"), source: "log", since: TODAY }]);
    expect(hurt.plan.today).toMatchObject({ mark: "stopped" });
    expect(hurt.plan.today.partly).toBeUndefined();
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

describe("today on home and on the plan page", () => {
  const plan = fillPlan(docOf(), ctxAt());
  const workoutId = plan.workouts[0]!.id;
  const seen = (doc: UserDoc) => {
    const home = homeView(doc, NOW);
    const today = daysOf({ profile: doc.profile!, home })[0]!;
    return { home, mark: home.plan.today.mark, title: todayWords(home).title, card: planOf(home.plan.today), page: [today.about, today.note] };
  };
  const hurt = (doc: UserDoc, urgent = true) => reportPain(doc, ctxAt(), { area: "knee", urgent, source: "set" }).doc;

  it("say where a moved workout went", () => {
    const { doc } = applyDecision(plan, ctxAt(), { workoutId, decision: { action: "move", to: { day: "tomorrow" } } });
    expect(seen(doc)).toMatchObject({ title: "No workout today", page: ["No workout", "You moved it to tomorrow."] });
    // Moved back: it is simply there again.
    const copy = doc.workouts.find((workout) => workout.movedFrom === workoutId)!;
    const back = applyDecision(doc, ctxAt(), { workoutId: copy.id, decision: { action: "move", to: { day: "today", time: "18:00" } } }).doc;
    expect(seen(back)).toMatchObject({ mark: "planned", page: [expect.any(String), null] });
    expect(seen(back).home.plan.today.movedTo).toBeUndefined();
  });

  it("say the same after pain ended a workout that had begun, without a log", () => {
    const begun = startWorkout(plan, ctxAt(), { workoutId, virtualPt: false });
    const stopped = applyDecision(hurt(begun, false), ctxAt(), { workoutId, decision: { action: "stop", restFrom: NOW } }).doc;
    for (const doc of [hurt(begun), stopped]) {
      const { mark, card, page } = seen(doc);
      expect([mark, card.note, page[1]]).toEqual(["stopped", "Stopped early", "Stopped early"]);
      expect(card.title).toBe(page[0]);
    }
  });

  it("never say that somebody stopped who had not begun", () => {
    const { home, mark, title, card, page } = seen(hurt(plan));
    expect(mark).toBe("none");
    expect(home.days.at(-1)).toMatchObject({ mark: "none", isHurt: true });
    expect(page).toEqual(["No workout", "Rest well. Your health comes first."]);
    expect(JSON.stringify([title, card, page])).not.toMatch(/stopped/i);
    expect(todayWords({ ...home, restUntil: null }).title).toBe("No workout today");
    expect(todayWords({ ...home, restUntil: null, next: null })).toEqual({ title: "Nothing planned", lines: ["Rest until your injury is cleared."] });
  });
});
