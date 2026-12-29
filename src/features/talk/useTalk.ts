import { useEffect, useEffectEvent, useReducer, useRef, useState } from "react";
import type { Line } from "@/contracts/calls";
import { NOTE_SECONDS } from "@/contracts/logs";
import { amountsIn } from "@/domain/numbers";
import type { Id } from "@/domain/types";
import { ClipPlayer } from "@/live/clip-player";
import { openMicrophone } from "@/live/microphone";
import { endOfSpeech } from "@/live/quiet";
import { noteFormat, recordNote } from "@/live/recorder";
import { unlockSound } from "@/live/sound";
import { ApiError } from "../api";
import { useApi } from "../useApi";
import { forDay, historyOf, NOT_HEARD, painAnswerIn, reduce, START, type Told } from "./turns";

/** Longer than the time between the two taps of a double tap. */
const SETTLE_MS = 600;
/** After so many sentences in a row that nobody could read, the conversation ends. */
const MOST_MISSED = 2;
const NO_MICROPHONE = "We found no microphone. Connect one and try again.";
const MICROPHONE_IN_USE = "The microphone does not work now. Maybe another app uses it.";

const isNamed = (error: unknown, ...names: string[]): boolean => error instanceof DOMException && names.includes(error.name);

interface Recording { drop: AbortController; stop: AbortController; isOpen: boolean }
interface About {
  /** The workout that the talk is about. Null means today's. */
  workoutId: Id | null;
  /** The open workout of yesterday, for somebody who talks about it without being asked. */
  yesterday: Id | null;
}

/** The talk: one recording, her answer, and her voice. It lives as long as the page. */
export function useTalk({ workoutId, yesterday }: About, onLevel: (level: number) => void, onPainYes: () => void) {
  const api = useApi();
  const [state, dispatch] = useReducer(reduce, START);
  const [isMuted, setMuted] = useState(false);
  /** The conversation: she listens again after each answer, until it ends. Another object is another conversation. */
  const talk = useRef<object | null>(null);
  const [isTalking, setTalking] = useState(false);
  const begin = () => {
    talk.current = {};
    setTalking(true);
  };
  const end = () => {
    talk.current = null;
    setTalking(false);
  };
  /** How often in a row nothing was understood. */
  const missed = useRef(0);
  /** Set after each drawing of the page. A request that is under way must use what the page says now. */
  const now = useRef({ state, isMuted, workoutId, yesterday, onLevel, onPainYes });
  useEffect(() => void (now.current = { state, isMuted, workoutId, yesterday, onLevel, onPainYes }));

  /** The one recording, until its microphone is off. `drop` forgets it, `stop` keeps it. */
  const recording = useRef<Recording | null>(null);
  /** The question that waits for an answer. An answer to any other one comes too late. */
  const question = useRef<object | null>(null);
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
    end();
    if (error instanceof ApiError && error.code === "RATE_LIMITED") return dispatch({ type: "off", why: "today" });
    again.current = retry;
    dispatch({ type: "failed", text: error instanceof ApiError && error.code === "NETWORK" ? "No connection." : "That did not work." });
  };

  const ask = (told: Told, painAsked: boolean, signal: AbortSignal) => {
    const { state: { log }, workoutId: about } = now.current;
    return api.talk({ words: told.words, history: told.history, workoutId: about, log, painAsked }, signal);
  };
  const answer = async (told: Told, painAsked = false) => {
    const { signal } = page.current!;
    const mine = (question.current = {});
    const mineTalk = talk.current;
    const isLate = () => isLeft(signal) || question.current !== mine;
    dispatch({ type: "step", step: "thinking" });
    try {
      const reply = await ask(told, painAsked, signal);
      if (isLate()) return;
      dispatch({ type: "answered", reply, told, isAsked: painAsked });
      const isOver = reply.propose?.kind === "log" && now.current.state.saved.includes(reply.propose.workoutId);
      // Then the page says something else than the line.
      const isSaid = !isOver && !reply.isDown && !(painAsked && reply.askPain);
      // The questions about pain are on the screen, and a server that is down will not hear the next sentence either.
      if (reply.askPain || reply.isDown) end();
      if (isSaid) await speak(reply.line);
      if (mineTalk && talk.current === mineTalk && !isLate() && !recording.current) void record();
    } catch (error) {
      if (!isLate()) fail(error, () => void answer(told, painAsked));
    }
  };
  /** After a pain report: the sets that were told with it, or the correction. The advice is on the screen meanwhile. */
  const readReported = async (told: Told) => {
    const { signal } = page.current!;
    const mine = (question.current = {});
    // Nobody has read a typed line for sets yet.
    const hasSets = told.draft !== null || now.current.state.log !== null || amountsIn(told.words).size > 0;
    if (hasSets) dispatch({ type: "step", step: "thinking" });
    const reply = hasSets ? await ask(told, true, signal).catch(() => null) : null;
    if (!isLeft(signal) && question.current === mine) dispatch({ type: "reported", reply, told });
  };
  /** Nothing more is logged. An answer that is still on its way is not shown. */
  const dropCards = () => {
    question.current = null;
    dispatch({ type: "dropCards" });
  };
  const tell = (words: Omit<Told, "history">) => {
    const heard = forDay(words, now.current.workoutId, now.current.yesterday);
    const { state: before } = now.current;
    const history = historyOf(before.turns);
    dispatch({ type: "said", words: heard.words });
    const said = painAnswerIn(heard.words, before);
    if (said === "yes") {
      end();
      dispatch({ type: "step", step: "ready" });
      return now.current.onPainYes();
    }
    if (said === "no") {
      dispatch({ type: "painAnswered" });
      return void answer(before.ask!.told, true);
    }
    void answer({ ...heard, history });
  };
  const notHeard = () => {
    dispatch({ type: "step", step: "ready" });
    dispatch({ type: "maaya", text: NOT_HEARD });
    missed.current++;
    if (missed.current > MOST_MISSED) end();
    else if (talk.current) void record();
  };
  const hear = async (blob: Blob) => {
    const { signal } = page.current!;
    dispatch({ type: "step", step: "hearing" });
    try {
      const heard = await api.hearTalk(now.current.workoutId, blob, signal);
      if (isLeft(signal)) return;
      if (heard.words.trim()) {
        missed.current = 0;
        tell({ ...heard, words: heard.words.trim() });
      } else notHeard();
    } catch (error) {
      if (!isLeft(signal)) fail(error, () => void hear(blob));
    }
  };

  const record = async (): Promise<void> => {
    if (recording.current) return;
    const format = noteFormat();
    if (!format) {
      end();
      return dispatch({ type: "off", why: "noRecorder" });
    }
    const mine: Recording = (recording.current = { drop: new AbortController(), stop: new AbortController(), isOpen: false });
    const { signal } = mine.drop;
    signal.addEventListener("abort", () => mine.stop.abort(), { once: true });
    dispatch({ type: "step", step: "opening" });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let blob: Blob | null = null;
    try {
      const stream = await openMicrophone(signal);
      mine.isOpen = true;
      dispatch({ type: "step", step: "recording" });
      timer = setTimeout(() => mine.stop.abort(), NOTE_SECONDS * 1_000);
      const look = endOfSpeech(Date.now());
      blob = await recordNote(stream, format, mine.stop.signal, (level) => {
        now.current.onLevel(level);
        const heard = look(level, Date.now());
        if (heard === "over") mine.stop.abort();
        else if (heard === "nobody") {
          end();
          mine.drop.abort();
        }
      });
    } catch (error) {
      if (!signal.aborted) {
        mine.drop.abort();
        recording.current = null;
        if (error instanceof Error && error.message === "recorder") return notHeard();
        end();
        if (isNamed(error, "NotAllowedError", "SecurityError")) return dispatch({ type: "off", why: "refused" });
        again.current = () => void record();
        return dispatch({ type: "failed", text: isNamed(error, "NotFoundError") ? NO_MICROPHONE : MICROPHONE_IN_USE });
      }
    } finally {
      clearTimeout(timer);
    }
    const isDropped = signal.aborted;
    // The microphone is off before anything is sent or said.
    mine.drop.abort();
    recording.current = null;
    if (isDropped || !blob) dispatch({ type: "step", step: "ready" });
    else if (blob.size === 0) notHeard();
    else void hear(blob);
  };

  const tap = () => {
    unlockSound();   // inside the tap
    if (Date.now() - tappedAt.current < SETTLE_MS) return;
    tappedAt.current = Date.now();
    const open = recording.current;
    if (open) (open.isOpen ? open.stop : open.drop).abort();
    else if (state.step === "ready" || state.step === "speaking") {
      stopSound();
      if (!talk.current) begin();
      missed.current = 0;
      void record();
    }
  };
  /** Ends the conversation. What she is saying stops, and what is not sent yet is forgotten. */
  const endTalk = () => {
    end();
    recording.current?.drop.abort();
    stopSound();
  };
  const isFree = state.step === "ready" || state.step === "speaking";
  /** A chip, which acts like spoken words. */
  const choose = (words: string) => {
    unlockSound();
    if (!isFree || state.off === "today") return;
    stopSound();
    tell({ words, draft: null, workoutId: null });
  };
  /** A typed line. Pain has to reach the server also when the limit of the day is reached. */
  const type = (words: string) => {
    unlockSound();
    if (!isFree) return;
    stopSound();
    tell({ words, draft: null, workoutId: null });
  };
  const mute = () => {
    unlockSound();
    if (!isMuted) stopSound();
    setMuted(!isMuted);
  };

  const quieten = useEffectEvent(() => {
    end();
    stopSound();
  });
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

  return { state, dispatch, isFree, isMuted, isTalking, endTalk, tap, choose, type, mute, stopSound, retry: () => again.current(), dropCards, readReported, answerPain: (told: Told) => void answer(told, true) };
}
