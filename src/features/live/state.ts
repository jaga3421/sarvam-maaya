import type { CallCard, HomeView, LiveView, WorkoutCard, WorkoutView } from "@/contracts/calls";
import type { Problem } from "../home/useHome";
import type { Logged } from "../log/Log";
import type { DoneSets } from "../workout/progress";

/** What the page was opened for: "Start workout", "I did train", or the workout of yesterday on home. */
export type Wants = "workout" | "log" | "yesterday" | null;

/** What /app/live shows. The address stays the same in all of them. */
export type LiveState =
  | { view: "loading" }
  | { view: "failed"; problem: Problem }
  | { view: "idle"; workout: WorkoutCard | null; note: string; restUntil?: string | null }
  | { view: "workout"; workout: WorkoutView }
  /**
   * `done` comes from the workout that has just ended here. Null when the log was opened by itself. `after` is the call
   * that ended with "I did train", because its questions about pain can still be open.
   */
  | { view: "log"; workout: WorkoutView; done: DoneSets | null; after?: CallCard }
  | { view: "saved"; logged: Logged }
  | { view: "incoming"; call: CallCard }
  | { view: "connecting"; call: CallCard }
  /** `toLog`: the person said that they did train, so the log follows the call. `note`: another workout had to make room. */
  | { view: "call"; call: CallCard; news: string; toLog?: WorkoutView; note?: string }
  /** `closed`: it had ended before this page got to it. `elsewhere`: another window has it. */
  | { view: "ended"; how: "finished" | "lost" | "missed" | "closed" | "elsewhere"; call: CallCard; home: HomeView | null; note?: string };

export type LiveEvent =
  | { type: "loaded"; live: LiveView; named: CallCard | null; wants?: Wants }
  | { type: "train"; workout: WorkoutView }
  | { type: "log"; workout: WorkoutView; done: DoneSets | null }
  | { type: "logged"; logged: Logged }
  /** Pain stopped the workout, so there is nothing to log and nothing to start. */
  | { type: "stopped" }
  | { type: "failed"; problem: Problem }
  /** The call that rings now, or null, as the server says between calls. */
  | { type: "active"; call: CallCard | null }
  /** What became of a call that stopped ringing here. */
  | { type: "gone"; call: CallCard }
  | { type: "putOff"; note: string; workout: WorkoutCard | null }
  | { type: "answered" }
  /** The answer came to nothing. The page loads again to see what is true. */
  | { type: "dropped" }
  | { type: "live" }
  | { type: "refreshed"; call: CallCard; home: HomeView | null; note?: string }
  | { type: "over"; how: "finished" | "lost" };

export const INITIAL: LiveState = { view: "loading" };

/** Between calls the page looks for a ring, and only then may a ring take over. */
export const isBetweenCalls = ({ view }: LiveState): boolean => view === "idle" || view === "incoming" || view === "ended" || view === "saved";

/** A workout of a later day cannot be started or logged, and a closed one is over. */
export const canTrain = ({ state, when }: WorkoutCard): boolean =>
  state === "in_progress" || ((state === "planned" || state === "confirmed") && when.startsWith("today "));

function closed(call: CallCard): LiveState {
  const how = call.state === "missed" ? "missed" : call.state === "in_call" ? "elsewhere" : "closed";
  return { view: "ended", how, call, home: null };
}

export function reduce(state: LiveState, event: LiveEvent): LiveState {
  switch (event.type) {
    case "loaded": {
      // Asked for before a tap on Answer or Start. It must not hide a call or a workout that is on.
      if (["connecting", "call", "workout", "log"].includes(state.view)) return state;
      const { live, named, wants } = event;
      if (wants === "yesterday") {
        if (live.toConfirm) return { view: "log", workout: live.toConfirm, done: null };
      } else if (wants && live.workout && canTrain(live.workout)) {
        return wants === "log" ? { view: "log", workout: live.workout, done: null } : { view: "workout", workout: live.workout };
      }
      if (live.call) return live.show === "incoming" ? { view: "incoming", call: live.call } : closed(live.call);
      // An old notification can be tapped late. A planned call is nothing to look at yet.
      if (named && named.state !== "scheduled" && named.state !== "ringing") return closed(named);
      // A reload in the middle of a workout goes on with it. One that is only planned waits for its button.
      if (!named && live.workout?.state === "in_progress") return { view: "workout", workout: live.workout };
      return { view: "idle", workout: live.workout, note: "", restUntil: live.restUntil };
    }
    case "train":
      return ["idle", "ended", "log"].includes(state.view) ? { view: "workout", workout: event.workout } : state;
    case "log":
      if (state.view === "call") return { ...state, toLog: event.workout };
      return state.view === "workout" ? { view: "log", workout: event.workout, done: event.done } : state;
    case "logged":
      return state.view === "log" ? { view: "saved", logged: event.logged } : state;
    case "stopped":
      if (state.view === "call") return { ...state, toLog: undefined };
      return state.view === "log" && state.after ? { view: "ended", how: "finished", call: state.after, home: null } : state;
    case "failed":
      return state.view === "loading" || state.view === "failed" ? { view: "failed", problem: event.problem } : state;
    case "active":
      if (!isBetweenCalls(state) || event.call?.state !== "ringing") return state;
      return state.view === "incoming" && state.call.id === event.call.id ? state : { view: "incoming", call: event.call };
    case "gone":
      return (state.view === "incoming" || (state.view === "ended" && state.how === "elsewhere")) && state.call.id === event.call.id
        ? closed(event.call) : state;
    case "putOff":
      return state.view === "incoming" ? { view: "idle", note: event.note, workout: event.workout } : state;
    case "answered":
      return state.view === "incoming" ? { view: "connecting", call: state.call } : state;
    case "dropped":
      return state.view === "connecting" ? INITIAL : state;
    case "live":
      return state.view === "connecting" ? { view: "call", call: state.call, news: "" } : state;
    case "refreshed": {
      const { call, home } = event;
      if (!("call" in state) || state.call.id !== call.id) return state;
      if (state.view === "ended") return { ...state, call, home: home ?? state.home };
      if (state.view !== "call") return { ...state, call };
      const changed = whatWasTold(state.call.pain, call.pain) ?? whatChanged(state.call.workout, call.workout);
      return { ...state, call, news: event.note ?? changed ?? state.news, note: event.note ?? (changed ? undefined : state.note) };
    }
    case "over":
      if (state.view !== "connecting" && state.view !== "call") return state;
      if (state.view === "call" && state.toLog && !state.call.pain?.urgent) return { view: "log", workout: state.toLog, done: null, after: state.call };
      return { view: "ended", how: event.how, call: state.call, home: null, ...(state.view === "call" && state.note && { note: state.note }) };
  }
}

/** Pain that the coach has just saved. An urgent report also has its own page. */
function whatWasTold(before: CallCard["pain"], after: CallCard["pain"]): string | null {
  if (!after || (before?.area === after.area && before.urgent === after.urgent)) return null;
  if (after.urgent) return "Your workout is stopped";
  return after.area === "other" ? "Saved that something hurts" : `Saved that your ${after.area} hurts`;
}

function whatChanged(before: WorkoutCard, after: WorkoutCard): string | null {
  if (after.state === "skipped" && before.state !== "skipped") return "Skipped";
  return after.startAt === before.startAt ? null : `Moved to ${after.when}`;
}
