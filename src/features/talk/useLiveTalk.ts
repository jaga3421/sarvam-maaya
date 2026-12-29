import { useEffect, useRef, useState } from "react";
import { type CallSession, startSession } from "@/live/call-session";
import type { CallEngine } from "@/live/engines/types";
import { unlockSound } from "@/live/sound";
import { useWakeLock } from "@/live/useWakeLock";
import { ApiError } from "../api";
import { askForMicrophone, letGo } from "../live/microphone";
import { usePhoneCall } from "../live/phone-call";
import { useApi } from "../useApi";

/** Apart from the page, because the voice package is large and only a live talk needs it. */
const loadLiveEngine = () => import("@/live/engines/voice-agent");

const REFRESH_MS = 5_000;
/** What was said last can be saved a moment after the end. */
const LAST_LOOK_MS = 3_000;

export const NO_MICROPHONE = "Maaya needs your microphone for a live call. Allow it in your browser, then try again.";
const NOT_STARTED = "Maaya could not pick up. Try again, or go on in the chat.";
const LOST = "The line was lost. What you agreed on is saved.";
const ENDED = "The call has ended.";

export interface LiveCall {
  phase: "starting" | "live" | "over";
  startedAt: number;
  isMuted: boolean;
  isWrappingUp: boolean;
  coach: string;
  you: string;
  /** Why it is over, unless the person hung up. */
  end: string;
}
const NEW: LiveCall = { phase: "starting", startedAt: 0, isMuted: false, isWrappingUp: false, coach: "", you: "", end: "" };

interface Options {
  /** The coach can have saved something. Must stay the same function. */
  refresh: () => Promise<void>;
  onLevel: (level: number) => void;
  /** Each sentence of the person. */
  onSaid?: (text: string) => void;
}

/** One live talk at a time. `call` is null when there is none, and stays after the end until the person has read why. */
export function useLiveTalk({ refresh, onLevel, onSaid }: Options) {
  const api = useApi();
  const [call, setCall] = useState<LiveCall | null>(null);
  const session = useRef<CallSession | null>(null);
  const engine = useRef<CallEngine | null>(null);
  /** Made in the tap. Whatever comes back after it was aborted is let go at once. */
  const wanted = useRef<AbortController | null>(null);
  const update = (change: Partial<LiveCall>) => setCall((now) => now && { ...now, ...change });

  const isLive = call?.phase === "live";
  const isOn = isLive || call?.phase === "starting";
  useWakeLock(isOn);
  useEffect(() => {
    if (!isLive) return;
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => {
      clearInterval(timer);
      void refresh();
      setTimeout(() => void refresh(), LAST_LOOK_MS);
    };
  }, [isLive, refresh]);
  // Nothing may listen or speak once the page is gone.
  useEffect(() => {
    const leave = () => {
      if (session.current) session.current.leave();
      else wanted.current?.abort();
      wanted.current = null;
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);

  const connect = async (stop: AbortController) => {
    const mic = await askForMicrophone();
    if (stop.signal.aborted) return letGo(mic);
    if (mic.state !== "granted") {
      wanted.current = null;
      return update({ phase: "over", end: NO_MICROPHONE });
    }
    let hasStarted = false;
    session.current = startSession({
      async answer({ fallbackFrom }) {
        // There is no script to step down to: the chat is still there.
        if (fallbackFrom) throw new Error("The live talk did not start");
        return api.talkLive();
      },
      // The voice service tells the server how long it was.
      connected: async () => {},
      finish: () => {},
      async engineFor() {
        const { voiceAgentEngine } = await loadLiveEngine();
        return (engine.current = voiceAgentEngine());
      },
    }, "granted", {
      state: () => {},
      changed: () => void refresh(),
      line({ who, text }) {
        update({ [who]: text });
        if (who === "you") onSaid?.(text);
      },
      level: onLevel,
      live() {
        hasStarted = true;
        letGo(mic);
        update({ phase: "live", startedAt: Date.now() });
      },
      wrapUp: () => update({ isWrappingUp: true }),
      over({ by, problem }) {
        letGo(mic);
        session.current = null;
        engine.current = null;
        wanted.current = null;
        if (by === "user") return setCall(null);
        const why = problem instanceof ApiError ? problem.message : NOT_STARTED;
        update({ phase: "over", end: !hasStarted ? why : by === "network" || by === "error" ? LOST : ENDED });
      },
    }, stop);
  };

  const hangUp = () => {
    if (session.current) return session.current.hangUp();
    wanted.current?.abort();
    wanted.current = null;
    setCall(null);
  };
  usePhoneCall(isOn, isLive, hangUp);

  return {
    call,
    isOn,
    /** Call it inside the tap, for the sound and the microphone. */
    start() {
      if (wanted.current) return;
      const stop = new AbortController();
      wanted.current = stop;
      unlockSound();
      setCall(NEW);
      void connect(stop);
    },
    toggleMute() {
      if (!call) return;
      engine.current?.setMuted(!call.isMuted);
      update({ isMuted: !call.isMuted });
    },
    hangUp,
    close: () => setCall(null),
  };
}
