import type { CallCard, HomeView, LiveView, WorkoutCard } from "@/contracts/calls";
import type { Problem } from "../home/useHome";

/** What /app/live shows. The address stays the same in all of them. */
export type LiveState =
  | { view: "loading" }
  | { view: "failed"; problem: Problem }
  | { view: "idle"; workout: WorkoutCard | null; note: string }
  | { view: "incoming"; call: CallCard }
  | { view: "connecting"; call: CallCard }
  | { view: "call"; call: CallCard; news: string }
  /** `closed`: it had ended before this page got to it. `elsewhere`: another window has it. */
  | { view: "ended"; how: "finished" | "lost" | "missed" | "closed" | "elsewhere"; call: CallCard; home: HomeView | null };

export type LiveEvent =
  | { type: "loaded"; live: LiveView; named: CallCard | null }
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
  | { type: "refreshed"; call: CallCard; home: HomeView | null }
  | { type: "over"; how: "finished" | "lost" };

export const INITIAL: LiveState = { view: "loading" };

/** Between calls the page looks for a ring, and only then may a ring take over. */
export const isBetweenCalls = ({ view }: LiveState): boolean => view === "idle" || view === "incoming" || view === "ended";

function closed(call: CallCard): LiveState {
  const how = call.state === "missed" ? "missed" : call.state === "in_call" ? "elsewhere" : "closed";
  return { view: "ended", how, call, home: null };
}

export function reduce(state: LiveState, event: LiveEvent): LiveState {
  switch (event.type) {
    case "loaded": {
      // Asked for before the tap on Answer. It must not hide a call that is on.
      if (state.view === "connecting" || state.view === "call") return state;
      const { live, named } = event;
      if (live.call) return live.show === "incoming" ? { view: "incoming", call: live.call } : closed(live.call);
      // An old notification can be tapped late. A planned call is nothing to look at yet.
      if (named && named.state !== "scheduled" && named.state !== "ringing") return closed(named);
      return { view: "idle", workout: live.workout, note: "" };
    }
    case "failed":
      return state.view === "loading" || state.view === "failed" ? { view: "failed", problem: event.problem } : state;
    case "active":
      if (!isBetweenCalls(state) || event.call?.state !== "ringing") return state;
      return state.view === "incoming" && state.call.id === event.call.id ? state : { view: "incoming", call: event.call };
    case "gone":
      return state.view === "incoming" && state.call.id === event.call.id ? closed(event.call) : state;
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
      return { ...state, call, news: whatChanged(state.call.workout, call.workout) ?? state.news };
    }
    case "over":
      return state.view === "connecting" || state.view === "call" ? { view: "ended", how: event.how, call: state.call, home: null } : state;
  }
}

function whatChanged(before: WorkoutCard, after: WorkoutCard): string | null {
  if (after.state === "skipped" && before.state !== "skipped") return "Skipped";
  return after.startAt === before.startAt ? null : `Moved to ${after.when}`;
}
