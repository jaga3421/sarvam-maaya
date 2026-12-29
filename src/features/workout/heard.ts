import type { Command } from "@/contracts/commands";

// What a heard command does in the workout. It only decides, so that every state can be tested without a page.

/** So long a "stop" can be said again to end the workout. It holds the question itself, which takes about 6 seconds. [TUNE] */
export const STOP_AGAIN_MS = 20_000;

/** A "stop" that was asked back: when, and at which set. */
export interface StopAsked { at: number; place: string }

export interface Now {
  /** The move is held for some seconds, and not counted in reps. */
  isHoldMove: boolean;
  /** Seconds held so far. Null when no hold is on. 0 in the countdown. */
  held: number | null;
  isResting: boolean;
  /** Sets of this move that are done. */
  count: number;
  /** This "stop" was said while the hold was on that a "stop" has just ended. */
  isHoldStopped: boolean;
  /** Changes with every set and move. */
  place: string;
  now: number;
  asked: StopAsked | null;
}

export type Action = "pain" | "finish" | "askStop" | "stopHold" | "left" | "restMore" | "endRest" | "startHold" | "endHold" | "setDone";
/** Without an action nothing changes, and `text` says what would work. */
export type Answer = { action: Action } | { action: null; text: string };

const only = (text: string): Answer => ({ action: null, text });

export function answerTo(command: Command, { isHoldMove, held, isResting, count, isHoldStopped, place, now, asked }: Now): Answer {
  switch (command) {
    case "hurts":
      return { action: "pain" };
    case "stop":
      if (isHoldStopped) return only("Hold stopped.");
      if (held !== null) return { action: "stopHold" };
      // Without its first sound, a spoken "done" can be heard as "stop". So one "stop" alone never ends the workout.
      return { action: asked?.place === place && now - asked.at <= STOP_AGAIN_MS ? "finish" : "askStop" };
    case "left":
      return { action: "left" };
    case "rest_more":
      return count === 0 || held !== null ? only("You can rest more after a set.") : { action: "restMore" };
    case "next":
      // It never skips a move and never counts a set of reps, because it can be a "done" that was heard wrong.
      if (held !== null) return only("Say “done” to end the hold.");
      if (isResting) return { action: "endRest" };
      return isHoldMove ? { action: "startHold" } : only("Say “done” after the set.");
    case "done":
      if (isResting) return only("Say “next” to end the rest.");
      if (held !== null) return held < 1 ? only("The hold has not started yet.") : { action: "endHold" };
      return isHoldMove ? only("Say “next” to start the hold.") : { action: "setDone" };
  }
}

/** Spoken, because the phone lies on the floor. Doing nothing goes on with the workout. */
export const stopQuestion = ({ isResting, isHoldMove }: Pick<Now, "isResting" | "isHoldMove">): string =>
  `To end the workout, say “stop” again.${isResting || isHoldMove ? "" : " If your set is done, say “done”."}`;
