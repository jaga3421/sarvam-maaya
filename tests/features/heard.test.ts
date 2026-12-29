import { expect, it } from "vitest";
import { COMMANDS } from "@/domain/commands";
import { answerTo, type Now, STOP_AGAIN_MS, stopQuestion } from "@/features/workout/heard";

const SET: Now = { isHoldMove: false, held: null, isResting: false, count: 1, isHoldStopped: false, place: "squat,1,", now: 100_000, asked: null };
const REST: Now = { ...SET, isResting: true };
const HOLD_NEXT: Now = { ...SET, isHoldMove: true, place: "plank,1," };
const COUNTDOWN: Now = { ...HOLD_NEXT, held: 0 };
const HOLD: Now = { ...HOLD_NEXT, held: 12 };
const ALL = { SET, REST, HOLD_NEXT, COUNTDOWN, HOLD };
const does = (command: Parameters<typeof answerTo>[0]) => Object.fromEntries(Object.entries(ALL).map(([name, now]) => [name, answerTo(command, now).action]));

it("never skips a move or counts a set of reps for a next, which can be a done that was heard wrong", () => {
  expect(does("next")).toEqual({ SET: null, REST: "endRest", HOLD_NEXT: "startHold", COUNTDOWN: null, HOLD: null });
  expect(answerTo("next", SET)).toEqual({ action: null, text: "Say “done” after the set." });
  expect(answerTo("next", HOLD)).toEqual({ action: null, text: "Say “done” to end the hold." });
});

it("counts a set only for a done in a set, or in a hold that has begun", () => {
  expect(does("done")).toEqual({ SET: "setDone", REST: null, HOLD_NEXT: null, COUNTDOWN: null, HOLD: "endHold" });
});

it("ends a hold at once with stop, and asks before it ends the workout", () => {
  expect(does("stop")).toEqual({ SET: "askStop", REST: "askStop", HOLD_NEXT: "askStop", COUNTDOWN: "stopHold", HOLD: "stopHold" });
  expect(answerTo("stop", { ...HOLD_NEXT, isHoldStopped: true })).toEqual({ action: null, text: "Hold stopped." });
});

it("ends the workout with a second stop at the same set, and only for a while", () => {
  const asked = { at: SET.now, place: SET.place };
  const again = (more: Partial<Now>) => answerTo("stop", { ...SET, asked, ...more }).action;
  expect(again({ now: SET.now + 5_000 })).toBe("finish");
  expect(again({ now: SET.now + 5_000, isResting: true })).toBe("finish");
  expect(again({ now: SET.now + STOP_AGAIN_MS + 1 })).toBe("askStop");
  expect(again({ now: SET.now + 5_000, place: "squat,2," })).toBe("askStop");
  // A hold that has begun since then is what "stop" means.
  expect(again({ now: SET.now + 5_000, isHoldMove: true, held: 3 })).toBe("stopHold");
});

it("goes to the pain questions in every state, also after a stop that was asked back", () => {
  for (const now of Object.values(ALL)) {
    expect(answerTo("hurts", now)).toEqual({ action: "pain" });
    expect(answerTo("hurts", { ...now, asked: { at: now.now, place: now.place } })).toEqual({ action: "pain" });
  }
});

it("ends the workout for no first command, whatever it is", () => {
  for (const command of COMMANDS) expect(Object.values(does(command))).not.toContain("finish");
});

it("tells how to end the workout, and how to count the set where one can be on", () => {
  expect(stopQuestion(SET)).toBe("To end the workout, say “stop” again. If your set is done, say “done”.");
  expect(stopQuestion(REST)).toBe("To end the workout, say “stop” again.");
  expect(stopQuestion(HOLD_NEXT)).toBe("To end the workout, say “stop” again.");
});
