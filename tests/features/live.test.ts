import { expect, it } from "vitest";
import type { CallCard, LiveView, WorkoutCard, WorkoutView } from "@/contracts/calls";
import type { Logged } from "@/features/log/Log";
import type { CallState } from "@/domain/types";
import { INITIAL, isBetweenCalls, type LiveEvent, type LiveState, reduce, type Wants } from "@/features/live/state";

const workout: WorkoutCard = {
  id: "w", date: "2026-12-26", startAt: "2026-12-26T13:30:00.000Z", when: "today at 7:00 PM", state: "planned", type: "yoga", moves: [] };
const call = (state: CallState, changes: Partial<CallCard> = {}): CallCard => ({ id: "c", kind: "pre_workout", state, workout, ...changes });
const live = (card: CallCard | null): LiveView => ({ call: card, workout: null, show: card ? (card.state === "ringing" ? "incoming" : "call") : "idle", restUntil: null, toConfirm: null });
const run = (...events: LiveEvent[]): LiveState => events.reduce(reduce, INITIAL);
const loaded = (card: CallCard | null, named: CallCard | null = card): LiveEvent => ({ type: "loaded", live: live(card), named });
const ringing = loaded(call("ringing"));
const talking: LiveEvent[] = [ringing, { type: "answered" }, { type: "live" }];

it("opens on what is going on", () => {
  expect(run(ringing).view).toBe("incoming");
  expect(run(loaded(null)).view).toBe("idle");
  expect(run(loaded(call("in_call")))).toMatchObject({ view: "ended", how: "elsewhere" });
});

it.each<[CallState, string]>([
  ["missed", "missed"], ["completed", "closed"], ["moved", "closed"], ["cancelled", "closed"], ["failed", "closed"], ["scheduled", "idle"],
])("an old notification of a %s call shows %s", (state, shown) => {
  const now = run(loaded(null, call(state)));
  expect(now.view === "ended" ? now.how : now.view).toBe(shown);
});

it("opens a workout only when asked to, or when it is under way", () => {
  const view = (changes: Partial<WorkoutView>) => ({ ...workout, items: [], sets: [], leftOut: [], virtualPt: false, restSeconds: 60, ...changes });
  const open = (changes: Partial<WorkoutView>, wants: Wants, named: CallCard | null = null) =>
    run({ type: "loaded", live: { call: null, workout: view(changes), show: "workout", restUntil: null, toConfirm: null }, named, wants }).view;
  expect(open({}, null)).toBe("idle");
  expect(open({}, "workout")).toBe("workout");
  expect(open({}, "log")).toBe("log");
  expect(open({ when: "tomorrow at 7:00 AM" }, "log")).toBe("idle");
  expect(open({ when: "tomorrow at 7:00 AM" }, "workout")).toBe("idle");
  expect(open({ state: "in_progress" }, null)).toBe("workout");
  expect(open({ state: "in_progress" }, null, call("missed"))).toBe("ended");
});

it("nothing takes the place of a workout that is on", () => {
  const view: WorkoutView = { ...workout, items: [], sets: [], leftOut: [], virtualPt: false, restSeconds: 60 };
  const on = run(loaded(null), { type: "train", workout: view });
  expect(on.view).toBe("workout");
  expect(isBetweenCalls(on)).toBe(false);
  for (const late of [ringing, loaded(null), { type: "active", call: call("ringing") } as LiveEvent]) expect(reduce(on, late)).toBe(on);
  const after = reduce(on, { type: "log", workout: view, done: {} });
  expect(after.view).toBe("log");
  for (const late of [ringing, loaded(null), { type: "active", call: call("ringing") } as LiveEvent]) expect(reduce(after, late)).toBe(after);
  expect(reduce(after, { type: "train", workout: view }).view).toBe("workout");
  expect(run(...talking, { type: "train", workout: view }).view).toBe("call");
});

it("\"I did train\" in a call opens the log when the call is over", () => {
  const view: WorkoutView = { ...workout, items: [], sets: [], leftOut: [], virtualPt: false, restSeconds: 60 };
  const during = run(...talking, { type: "log", workout: view, done: null });
  expect(during.view).toBe("call");
  expect(reduce(during, { type: "over", how: "finished" })).toMatchObject({ view: "log", workout: view, done: null });
});

it("the second call rings over what was saved", () => {
  const logged = { rows: [], isOther: false, saved: { home: {}, postCallId: "second", log: { entries: [] } } } as unknown as Logged;
  const saved = run(loaded(null), { type: "train", workout: { ...workout } as WorkoutView }, { type: "log", workout: {} as WorkoutView, done: {} }, { type: "logged", logged });
  expect(saved.view).toBe("saved");
  expect(isBetweenCalls(saved)).toBe(true);
  expect(reduce(saved, { type: "active", call: call("ringing", { id: "second" }) })).toMatchObject({ view: "incoming", call: { id: "second" } });
});

it("goes through a whole call and says what changed", () => {
  const moved = call("in_call", { workout: { ...workout, startAt: "2026-12-26T10:30:00.000Z", when: "today at 4:00 PM" } });
  const during = run(...talking, { type: "refreshed", call: moved, home: null });
  expect(during).toMatchObject({ view: "call", news: "Moved to today at 4:00 PM" });
  expect(reduce(during, { type: "refreshed", call: moved, home: null })).toMatchObject({ news: "Moved to today at 4:00 PM" });
  expect(reduce(during, { type: "over", how: "finished" })).toMatchObject({ view: "ended", how: "finished", call: { workout: { when: "today at 4:00 PM" } } });
  expect(run(...talking, { type: "over", how: "lost" })).toMatchObject({ view: "ended", how: "lost" });
});

it("no ring breaks into a call, and the next one shows after it", () => {
  const next: LiveEvent = { type: "active", call: call("ringing", { id: "second" }) };
  expect(run(...talking, next).view).toBe("call");
  expect(run(ringing, { type: "answered" }, next).view).toBe("connecting");
  expect(run(...talking, { type: "over", how: "finished" }, next)).toMatchObject({ view: "incoming", call: { id: "second" } });
  expect(run(loaded(null), next).view).toBe("incoming");
  expect(isBetweenCalls(run(...talking))).toBe(false);
});

it("a ring that stops says why, and late events change nothing", () => {
  expect(run(ringing, { type: "gone", call: call("missed") })).toMatchObject({ how: "missed" });
  expect(run(ringing, { type: "gone", call: call("in_call") })).toMatchObject({ how: "elsewhere" });
  expect(run(...talking, { type: "gone", call: call("in_call") }).view).toBe("call");
  expect(run(...talking, { type: "putOff", note: "x", workout: null }).view).toBe("call");
  expect(run(ringing, { type: "putOff", note: "Okay.", workout })).toEqual({ view: "idle", note: "Okay.", workout });
});

it("an error leaves a working page alone, but never one that waits", () => {
  const failed: LiveEvent = { type: "failed", problem: { message: "x", retryable: true } };
  expect(run(failed).view).toBe("failed");
  expect(run(ringing, failed).view).toBe("incoming");
  expect(run(ringing, { type: "answered" }, { type: "dropped" }, failed).view).toBe("failed");
});

it("a load asked for before the tap on Answer never hides the call", () => {
  for (const late of [ringing, loaded(null), loaded(call("in_call")), { type: "failed", problem: { message: "x", retryable: true } } as LiveEvent]) {
    expect(run(ringing, { type: "answered" }, late).view).toBe("connecting");
    expect(run(...talking, late).view).toBe("call");
  }
  expect(run(ringing, { type: "answered" }, { type: "dropped" }, ringing).view).toBe("incoming");
});

it("says when a call in another window is over", () => {
  const elsewhere = run(loaded(call("in_call")));
  expect(reduce(elsewhere, { type: "gone", call: call("completed") })).toMatchObject({ view: "ended", how: "closed" });
  expect(reduce(elsewhere, { type: "gone", call: call("completed", { id: "other" }) })).toBe(elsewhere);
});

it("keeps what happened to another workout until the end of the call, or the next change", () => {
  const moved = call("in_call", { workout: { ...workout, startAt: "2026-12-27T13:30:00.000Z", when: "tomorrow at 7:00 PM" } });
  const told = run(...talking, { type: "refreshed", call: moved, home: null, note: "Sunday moved." }, { type: "refreshed", call: moved, home: null });
  expect(told).toMatchObject({ view: "call", news: "Sunday moved." });
  expect(reduce(told, { type: "over", how: "finished" })).toMatchObject({ view: "ended", note: "Sunday moved." });
  const back = reduce(told, { type: "refreshed", call: call("in_call"), home: null });
  expect(reduce(back, { type: "over", how: "finished" })).not.toHaveProperty("note", "Sunday moved.");
});

it("pain wins over the log that would follow the call", () => {
  const view: WorkoutView = { ...workout, items: [], sets: [], leftOut: [], virtualPt: false, restSeconds: 60 };
  const log: LiveEvent = { type: "log", workout: view, done: null };
  const over: LiveEvent = { type: "over", how: "finished" };
  expect(run(...talking, log, over).view).toBe("log");
  expect(run(...talking, log, { type: "stopped" }, over).view).toBe("ended");
  expect(run(...talking, log, over, { type: "stopped" })).toMatchObject({ view: "ended", call: { id: "c" } });
});

it("tells what the coach saved about pain, once, and urgent pain wins over the log", () => {
  const told = (pain: CallCard["pain"], from = run(...talking)) => reduce(from, { type: "refreshed", call: call("in_call", { pain }), home: null });
  const knee = told({ area: "knee", urgent: false });
  expect(knee).toMatchObject({ view: "call", news: "Saved that your knee hurts" });
  expect(told({ area: "other", urgent: false })).toMatchObject({ news: "Saved that something hurts" });
  const urgent = told({ area: "other", urgent: true }, knee);
  expect(urgent).toMatchObject({ view: "call", news: "Your workout is stopped" });
  const view: WorkoutView = { ...workout, items: [], sets: [], leftOut: [], virtualPt: false, restSeconds: 60 };
  expect(reduce(reduce(urgent, { type: "log", workout: view, done: null }), { type: "over", how: "finished" }).view).toBe("ended");
});
