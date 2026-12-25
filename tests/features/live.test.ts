import { expect, it } from "vitest";
import type { CallCard, LiveView, WorkoutCard } from "@/contracts/calls";
import type { CallState } from "@/domain/types";
import { INITIAL, isBetweenCalls, type LiveEvent, type LiveState, reduce } from "@/features/live/state";

const workout: WorkoutCard = {
  id: "w", date: "2026-12-26", startAt: "2026-12-26T13:30:00.000Z", when: "today at 7:00 PM", state: "planned", type: "yoga", moves: [] };
const call = (state: CallState, changes: Partial<CallCard> = {}): CallCard => ({ id: "c", kind: "pre_workout", state, workout, ...changes });
const live = (card: CallCard | null): LiveView => ({ call: card, workout: null, show: card ? (card.state === "ringing" ? "incoming" : "call") : "idle" });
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
