import { useEffect, useEffectEvent, useReducer, useRef, useState } from "react";
import type { Line } from "@/contracts/calls";
import { NOTE_SECONDS } from "@/contracts/logs";
import type { Id } from "@/domain/types";
import { ClipPlayer } from "@/live/clip-player";
import { openMicrophone } from "@/live/microphone";
import { noteFormat, recordNote } from "@/live/recorder";
import { unlockSound } from "@/live/sound";
import { ApiError } from "../api";
import { useApi } from "../useApi";
import { historyOf, NOT_HEARD, reduce, START, type Told } from "./turns";

/** Longer than the time between the two taps of a double tap. */
const SETTLE_MS = 600;

/** The talk: one recording, her answer, and her voice. It lives as long as the page. */
export function useTalk(workoutId: Id | null, onLevel: (level: number) => void) {
  const api = useApi();
  const [state, dispatch] = useReducer(reduce, START);
  const [isMuted, setMuted] = useState(false);
  /** Set after each drawing of the page. A request that is under way must use what the page says now. */
  const now = useRef({ state, isMuted, workoutId, onLevel });
  useEffect(() => void (now.current = { state, isMuted, workoutId, onLevel }));

  /** `drop` forgets the recording, `stop` keeps it. */
  const recording = useRef<{ drop: AbortController; stop: AbortController } | null>(null);
  const page = useRef<AbortController | null>(null);
  const again = useRef<() => void>(() => {});
  const tappedAt = useRef(0);
  const player = useRef<ClipPlayer | null>(null);
  /** Her line that is being fetched or heard. */
  const sound = useRef<object | null>(null);

  const stopSound = () => {
    sound.current = null;
    player.current?.stop();
    dispatch({ type: "silent" });
  };
  const speak = async (line: Line | null) => {
    if (!line || now.current.isMuted || document.visibilityState === "hidden") return;
    const mine = (sound.current = {});
    dispatch({ type: "step", step: "speaking" });
    try {
      const data = await api.speakTalk(line);
      const context = unlockSound();
      if (data && context) {
        const clip = await context.decodeAudioData(data);
        if (sound.current !== mine) return;
        player.current ??= new ClipPlayer(context);
        await player.current.play(clip);
      }
    } catch {
      // The text is there.
    }
    if (sound.current !== mine) return;
    sound.current = null;
    dispatch({ type: "silent" });
  };

  const isLeft = (signal: AbortSignal) => signal.aborted;
  const fail = (error: unknown, retry: () => void) => {
    if (error instanceof ApiError && error.code === "RATE_LIMITED") return dispatch({ type: "off", why: "today" });
    again.current = retry;
    dispatch({ type: "failed", text: error instanceof ApiError && error.code === "NETWORK" ? "No connection." : "That did not work." });
  };

  const answer = async (told: Told, painAsked = false) => {
    const { signal } = page.current!;
    dispatch({ type: "step", step: "thinking" });
    try {
      const { state: { log }, workoutId: about } = now.current;
      const reply = await api.talk({ words: told.words, history: told.history, workoutId: about, log, painAsked }, signal);
      if (isLeft(signal)) return;
      dispatch({ type: "answered", reply, told });
      // Without an answer of the model the page says something else than the line.
      if (!reply.isDown) void speak(reply.line);
    } catch (error) {
      if (!isLeft(signal)) fail(error, () => void answer(told, painAsked));
    }
  };
  const tell = (heard: Omit<Told, "history">) => {
    const history = historyOf(now.current.state.turns);
    dispatch({ type: "said", words: heard.words });
    void answer({ ...heard, history });
  };
  const hear = async (blob: Blob) => {
    const { signal } = page.current!;
    dispatch({ type: "step", step: "hearing" });
    try {
      const heard = await api.hearTalk(now.current.workoutId, blob, signal);
      if (isLeft(signal)) return;
      if (heard.words.trim()) tell({ ...heard, words: heard.words.trim() });
      else dispatch({ type: "maaya", text: NOT_HEARD });
    } catch (error) {
      if (!isLeft(signal)) fail(error, () => void hear(blob));
    }
  };

  const record = async () => {
    const format = noteFormat();
    if (!format) return dispatch({ type: "off", why: "noRecorder" });
    const mine = (recording.current = { drop: new AbortController(), stop: new AbortController() });
    const { signal } = mine.drop;
    signal.addEventListener("abort", () => mine.stop.abort(), { once: true });
    dispatch({ type: "step", step: "opening" });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let blob: Blob | null = null;
    try {
      const stream = await openMicrophone(signal);
      dispatch({ type: "step", step: "recording" });
      timer = setTimeout(() => mine.stop.abort(), NOTE_SECONDS * 1_000);
      blob = await recordNote(stream, format, mine.stop.signal, (level) => now.current.onLevel(level));
    } catch (error) {
      if (!signal.aborted) {
        if (error instanceof Error && error.message === "recorder") dispatch({ type: "maaya", text: NOT_HEARD });
        else dispatch({ type: "off", why: "refused" });
        mine.drop.abort();
        recording.current = null;
        return;
      }
    } finally {
      clearTimeout(timer);
    }
    const isDropped = signal.aborted;
    // The microphone is off before anything is sent or said.
    mine.drop.abort();
    recording.current = null;
    if (isDropped || !blob) dispatch({ type: "step", step: "ready" });
    else if (blob.size === 0) dispatch({ type: "maaya", text: NOT_HEARD });
    else void hear(blob);
  };

  const tap = () => {
    unlockSound();   // inside the tap
    if (Date.now() - tappedAt.current < SETTLE_MS) return;
    tappedAt.current = Date.now();
    if (state.step === "opening") recording.current?.drop.abort();
    else if (state.step === "recording") recording.current?.stop.abort();
    else if (state.step === "ready" || state.step === "speaking") {
      stopSound();
      void record();
    }
  };
  const isFree = state.step === "ready" || state.step === "speaking";
  /** A chip, which acts like spoken words. */
  const choose = (words: string) => {
    unlockSound();
    if (!isFree || state.off === "today") return;
    stopSound();
    tell({ words, draft: null, workoutId: null });
  };
  const mute = () => {
    unlockSound();
    if (!isMuted) stopSound();
    setMuted(!isMuted);
  };

  const quieten = useEffectEvent(stopSound);
  useEffect(() => {
    const mine = (page.current = new AbortController());
    const drop = () => {
      recording.current?.drop.abort();
      quieten();
    };
    const look = () => document.visibilityState === "hidden" && drop();
    document.addEventListener("visibilitychange", look);
    window.addEventListener("pagehide", drop);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("pagehide", drop);
      mine.abort();
      page.current = null;
      recording.current?.drop.abort();
      sound.current = null;
      player.current?.stop();
    };
  }, []);

  return { state, dispatch, isFree, isMuted, tap, choose, mute, stopSound, retry: () => again.current(), answerPain: (told: Told) => void answer(told, true) };
}
