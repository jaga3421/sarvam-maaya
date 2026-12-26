import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { HomeView } from "@/contracts/calls";
import type { Id } from "@/domain/types";
import { ApiError } from "../api";
import { isSeen, markSeen } from "../pain/seen";
import { useApi } from "../useApi";

const REFRESH_MS = 60_000;
/** A ring lasts 60 seconds, and without notifications this page is the only one to show it. */
const RING_LOOK_MS = 4_000;

export interface Problem { message: string; retryable: boolean; code?: string }

export const problemOf = (error: unknown): Problem =>
  error instanceof ApiError ? error : { message: "Something went wrong. Try again.", retryable: true };

/** The home data, kept fresh while the page is looked at. A failed refresh leaves the last data in place. */
export function useHome() {
  const api = useApi();
  const router = useRouter();
  const [home, setHome] = useState<HomeView | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isRetrying, setRetrying] = useState(false);
  // Only the newest answer counts: a slow refresh must not undo a change that was saved after it began.
  const turn = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const next = await api.getHome();
      if (mine !== turn.current) return;
      setHome(next);
      setProblem(null);
    } catch (error) {
      if (mine !== turn.current) return;
      const code = error instanceof ApiError ? error.code : null;
      // The API client is already on its way to the sign-in page.
      if (code === "NOT_SIGNED_IN") return;
      if (code === "PROFILE_NEEDED") return router.replace("/app/onboarding");
      setProblem(problemOf(error));
    }
    setRetrying(false);
  }, [api, router]);

  const retry = () => {
    setRetrying(true);
    void refresh();
  };

  /** Takes the home data that came back with a saved change. */
  const accept = useCallback((next: HomeView) => {
    turn.current++;
    setHome(next);
    setProblem(null);
    setRetrying(false);
  }, []);

  useEffect(() => {
    // The first load, as a task of its own like every later one.
    const first = setTimeout(() => void refresh(), 0);
    // Without a connection the layout says so, and the page refreshes when it is back.
    const again = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void refresh();
    };
    const timer = setInterval(again, REFRESH_MS);
    document.addEventListener("visibilitychange", again);
    window.addEventListener("online", again);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("online", again);
    };
  }, [refresh]);

  /** The call in which the coach saved an urgent report that this person has not read about here. */
  const [urgentCall, setUrgentCall] = useState<Id | null>(null);
  const closeUrgent = () => {
    if (urgentCall) markSeen(urgentCall);
    setUrgentCall(null);
  };

  const isLooking = useRef(false);
  const lookForRing = useEffectEvent(async () => {
    if (isLooking.current || document.visibilityState !== "visible" || !navigator.onLine) return;
    isLooking.current = true;
    try {
      const { call, urgentCallId } = await api.getActiveCall();
      const isNews = !!urgentCallId && urgentCallId !== urgentCall && !isSeen(urgentCallId);
      if (isNews) setUrgentCall(urgentCallId);
      if (isNews || call?.id !== home?.activeCall?.id || call?.state !== home?.activeCall?.state) await refresh();
    } catch {
      // The next look is a few seconds away.
    }
    isLooking.current = false;
  });
  const mayRing = home?.callsConsent === true;
  useEffect(() => {
    if (!mayRing) return;
    const timer = setInterval(() => void lookForRing(), RING_LOOK_MS);
    return () => clearInterval(timer);
  }, [mayRing]);

  // A ring ends between two refreshes.
  const { activeCall, serverNow } = home ?? {};
  const ringLeft = activeCall?.ringEndsAt && serverNow ? Date.parse(activeCall.ringEndsAt) - Date.parse(serverNow) : null;
  useEffect(() => {
    if (ringLeft === null) return;
    const timer = setTimeout(() => void refresh(), Math.max(0, ringLeft) + 1_000);
    return () => clearTimeout(timer);
  }, [ringLeft, refresh]);

  return { home, problem, isRetrying, retry, refresh, accept, urgentCall, closeUrgent };
}
