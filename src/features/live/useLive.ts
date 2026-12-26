import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useReducer, useRef, useState } from "react";
import type { CallCard } from "@/contracts/calls";
import type { Id } from "@/domain/types";
import { type Api, ApiError } from "../api";
import { problemOf } from "../home/useHome";
import { isSeen, markSeen } from "../pain/seen";
import { INITIAL, isBetweenCalls, reduce, type Wants } from "./state";
import { useApi } from "../useApi";

const POLL_MS = 4_000;

/** The state of the page, loaded once and then kept in step with the server between calls. */
export function useLive(firstCallId: Id | null, wants: Wants) {
  const api = useApi();
  const [state, dispatch] = useReducer(reduce, INITIAL);

  const load = useCallback(async (callId: Id | null, wants: Wants = null) => {
    try {
      const [live, named] = await Promise.all([api.getLive(callId ?? undefined), callId ? find(api, callId) : null]);
      dispatch({ type: "loaded", live, named, wants });
    } catch (error) {
      // The API client is already on its way to the sign-in page.
      if (error instanceof ApiError && error.code === "NOT_SIGNED_IN") return;
      dispatch({ type: "failed", problem: problemOf(error) });
    }
  }, [api]);

  useEffect(() => {
    const first = setTimeout(() => void load(firstCallId, wants), 0);
    return () => clearTimeout(first);
  }, [load, firstCallId, wants]);

  const latest = useRef(state);
  useLayoutEffect(() => {
    latest.current = state;
  }, [state]);

  /** The call in which the coach saved an urgent report that this person has not read about here. */
  const [urgentCall, setUrgentCall] = useState<Id | null>(null);
  const [isStopped, setStopped] = useState(false);
  /** The advice was read. `callId` is the call on the page, whose report may not be known to the server yet. */
  const closeUrgent = (callId?: Id) => {
    if (callId) markSeen(callId);
    if (urgentCall) {
      markSeen(urgentCall);
      setStopped(true);
    }
    setUrgentCall(null);
  };

  const look = useEffectEvent(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const canRing = isBetweenCalls(state);
      const { call, urgentCallId } = await api.getActiveCall({ canRing });
      if (urgentCallId && !isSeen(urgentCallId)) setUrgentCall(urgentCallId);
      if (!canRing) return;
      // What the person did since then is newer: after "Later" an old answer must not bring the ring back.
      if (latest.current !== state) return;
      const shown = state.view === "incoming" ? "ringing" : state.view === "ended" && state.how === "elsewhere" ? "in_call" : null;
      if (shown && "call" in state && (call?.id !== state.call.id || call.state !== shown)) {
        const gone = await find(api, state.call.id);
        if (latest.current !== state) return;
        if (gone) dispatch({ type: "gone", call: gone });
      }
      dispatch({ type: "active", call });
    } catch {
      // The next look is a few seconds away.
    }
  });
  // In a workout only for an urgent report that comes after the call.
  const isLooking = isBetweenCalls(state) || state.view === "workout" || state.view === "log";
  useEffect(() => {
    if (!isLooking) return;
    const again = () => void look();
    const timer = setInterval(again, POLL_MS);
    document.addEventListener("visibilitychange", again);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [isLooking]);

  // A tapped notification names its call here, because the address must not change.
  const onMessage = useEffectEvent((event: MessageEvent) => {
    const { type, path } = (event.data ?? {}) as { type?: unknown; path?: unknown };
    if (type !== "open" || typeof path !== "string" || !isBetweenCalls(state)) return;
    const url = new URL(path, window.location.origin);
    if (url.pathname === "/app/live") void load(url.searchParams.get("call"));
  });
  useEffect(() => {
    const worker = navigator.serviceWorker as ServiceWorkerContainer | undefined;
    const listen = (event: MessageEvent) => onMessage(event);
    worker?.addEventListener("message", listen);
    return () => worker?.removeEventListener("message", listen);
  }, []);

  return { state, dispatch, load, urgentCall, closeUrgent, isStopped };
}

/** Null for a call that is unknown. */
async function find(api: Api, callId: Id): Promise<CallCard | null> {
  try {
    return (await api.getCall(callId)).call;
  } catch (error) {
    if (error instanceof ApiError && error.code === "NOT_FOUND") return null;
    throw error;
  }
}
