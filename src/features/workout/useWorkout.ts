import { useCallback, useEffect, useEffectEvent, useReducer, useRef, useState } from "react";
import type { MoveView, WorkoutView } from "@/contracts/calls";
import type { Id } from "@/domain/types";
import { ApiError } from "../api";
import { type Problem, problemOf } from "../home/useHome";
import { advance, type DoneSet, type Progress } from "./progress";
import { sendSets } from "./send-sets";
import { readProgress, writeProgress } from "./storage";
import { useApi } from "../useApi";

const LOOK_EVERY_MS = 15_000;

/**
 * The workout and the progress in it. Starts it on the server, and then looks now and then whether something closed
 * or changed it elsewhere, such as an urgent pain report in another tab.
 */
export function useWorkout(owner: string, first: WorkoutView) {
  const api = useApi();
  const [workout, setWorkout] = useState(first);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isLater, setLater] = useState(false);
  const [isResting, setResting] = useState(false);
  const [progress, dispatch] = useReducer(advance, first, (view): Progress => advance(readProgress(view.id), { type: "synced", workout: view }));
  const { id } = first;
  const isStarted = useRef(false);
  // Only the newest answer counts: a slow look must not undo a change that was saved after it began.
  const turn = useRef(0);

  const accept = useCallback((next: WorkoutView) => {
    turn.current++;
    setWorkout(next);
    setProblem(null);
    dispatch({ type: "synced", workout: next });
  }, []);

  const refresh = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const next = isStarted.current ? await api.getWorkout(id) : await api.startWorkout(id, { virtualPt: first.virtualPt });
      isStarted.current = true;
      if (mine === turn.current) accept(next);
    } catch (error) {
      if (mine !== turn.current) return;
      const code = error instanceof ApiError ? error.code : null;
      if (code === "NOT_SIGNED_IN") return;   // the API client is already on its way to the sign-in page
      if (code === "INVALID_INPUT") return setLater(true);
      if (code === "RESTING") return setResting(true);
      if (code === "WORKOUT_CLOSED") {
        // The next look asks how it was closed. Until then nothing more can be done in it.
        isStarted.current = true;
        setWorkout((old) => ({ ...old, state: "skipped" }));
        return void api.getWorkout(id).then(accept, () => {});
      }
      // The moves are on the screen already, so a workout goes on without a connection.
      if (!isStarted.current) setProblem(problemOf(error));
    }
  }, [api, id, first.virtualPt, accept]);

  const isOpen = ["planned", "confirmed", "in_progress"].includes(workout.state) && !isLater && !isResting;
  // They stay when the workout is closed: whoever trained until the day ended can still confirm it on home.
  useEffect(() => {
    if (isOpen) writeProgress(id, progress);
  }, [id, progress, isOpen]);

  // Every set goes to the server when it is done. Each look at the server shows what is still missing there.
  const latest = useRef(progress);
  const isSending = useRef(false);
  const refused = useRef(new Set<Id>());
  /** What the server has, with what was sent since the last look, so that it can be taken back at once. */
  const known = useRef(new Set<Id>());
  useEffect(() => {
    latest.current = progress;
    if (!isOpen || isSending.current) return;
    isSending.current = true;
    workout.sets.forEach((set) => known.current.add(set.id));
    void sendSets(api, id, known.current, refused.current, () => latest.current)
      .then((hasRemoved) => {
        isSending.current = false;
        // Without any set the type can change again.
        if (hasRemoved) void refresh();
      });
  }, [api, id, progress, workout.sets, isOpen, refresh]);

  const look = useEffectEvent(() => {
    if (document.visibilityState === "visible" && isOpen) void refresh();
  });
  useEffect(() => {
    const begin = setTimeout(() => look(), 0);
    const again = () => look();
    const timer = setInterval(again, LOOK_EVERY_MS);
    document.addEventListener("visibilitychange", again);
    window.addEventListener("online", again);
    return () => {
      clearTimeout(begin);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("online", again);
    };
  }, []);

  /** Adds a set, and starts the rest that may follow it. */
  const save = (move: MoveView, set: DoneSet) => {
    const now = Date.now();
    dispatch({ type: "set", move, set: { ...set, key: crypto.randomUUID(), at: now }, now, restSeconds: workout.restSeconds });
  };

  /** For an urgent report, which closes the workout also when the server has not heard of it yet. */
  const close = () => {
    turn.current++;
    setWorkout((old) => ({ ...old, state: "skipped", reason: "pain" }));
  };

  return { workout, progress, dispatch, save, problem, isLater, isResting, isOpen, accept, refresh, close };
}
