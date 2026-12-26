"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useSettled } from "@/components/ui/useSettled";
import { NOTE_SECONDS } from "@/contracts/logs";
import { VOICE_NOTE_TEXT } from "@/domain/notices";
import { openMicrophone } from "@/live/microphone";
import { noteFormat, recordNote } from "@/live/recorder";
import { unlockSound } from "@/live/sound";
import styles from "./log.module.css";

type Step = "ready" | "asking" | "recording" | "writing";
/** The words of the person are on their way: they still speak, or it is being written down. */
export type Listening = "recording" | "writing" | null;
/** Why there is no button any more. */
type Off = "refused" | "noRecorder";

const OFF: Record<Off, string> = {
  refused: "Microphone is off. Type your numbers instead.",
  noRecorder: "This browser cannot record. Type your numbers instead.",
};
const TROUBLE = {
  empty: "I did not catch that. Try again, or type it.",
  failed: "Voice logging is not available right now. Type your numbers.",
  unused: "We did not use your last recording. Say it again, or type it.",
};

interface Props<T> {
  /** Something else has the screen, such as a sheet. It turns the microphone off and drops the recording. */
  isBlocked: boolean;
  send: (recording: Blob, signal: AbortSignal) => Promise<T>;
  /** True when nothing was heard, so that this part can say so. */
  onHeard: (reply: T) => { isEmpty: boolean };
  onListening?: (listening: Listening) => void;
  /** An earlier recording was dropped before this part was shown again. */
  wasUnused?: boolean;
  /** True when a recording was dropped, false when a new one starts. */
  onUnused?: (isUnused: boolean) => void;
}

/**
 * Records one spoken note and sends it. The microphone opens only on the tap. It closes on Stop, after 30 seconds, and
 * when the page or this part goes away.
 */
export function VoiceNote<T>({ isBlocked, send, onHeard, onListening, wasUnused = false, onUnused }: Props<T>) {
  const [step, setStep] = useState<Step>("ready");
  const [off, setOff] = useState<Off | null>(null);
  const [trouble, setTrouble] = useState<keyof typeof TROUBLE | null>(wasUnused ? "unused" : null);
  const [seconds, setSeconds] = useState(0);
  const isSettled = useSettled(step);
  const bar = useRef<HTMLDivElement>(null);
  /** The recording under way. `drop` turns the microphone off and forgets it, `stop` keeps what was said. */
  const recording = useRef<{ drop: AbortController; stop: AbortController } | null>(null);
  const sending = useRef<AbortController | null>(null);

  const heard = useRef(onHeard);
  useEffect(() => void (heard.current = onHeard), [onHeard]);
  const tellListening = useEffectEvent((listening: Listening) => onListening?.(listening));
  useEffect(() => {
    if (step !== "recording" && step !== "writing") return;
    tellListening(step);
    return () => tellListening(null);
  }, [step]);
  const tellUnused = useEffectEvent(() => onUnused?.(true));

  useEffect(() => {
    if (isBlocked) recording.current?.drop.abort();
  }, [isBlocked]);
  useEffect(() => {
    const drop = () => recording.current?.drop.abort();
    const onHide = () => document.visibilityState === "hidden" && drop();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", drop);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", drop);
      drop();
      if (sending.current) tellUnused();
      sending.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (step !== "recording") return;
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const passed = Math.floor((Date.now() - startedAt) / 1000);
      setSeconds(Math.min(passed, NOTE_SECONDS));
      if (passed >= NOTE_SECONDS) recording.current?.stop.abort();
    }, 200);
    return () => clearInterval(timer);
  }, [step]);

  /** One recording, or null when there is none to send. */
  const record = async (): Promise<Blob | null> => {
    const format = noteFormat();
    if (!format) {
      setOff("noRecorder");
      return null;
    }
    const mine = (recording.current = { drop: new AbortController(), stop: new AbortController() });
    const { signal } = mine.drop;
    signal.addEventListener("abort", () => mine.stop.abort(), { once: true });
    try {
      setStep("asking");
      unlockSound();   // for the level bar, inside the tap
      const stream = await openMicrophone(signal);
      setSeconds(0);
      setStep("recording");
      const blob = await recordNote(stream, format, mine.stop.signal, (level) => bar.current?.style.setProperty("--level", level.toFixed(2)));
      if (!signal.aborted) return blob;
      setTrouble("unused");
      onUnused?.(true);
      return null;
    } catch (error) {
      if (!signal.aborted) {
        if (error instanceof Error && error.message === "recorder") setTrouble("failed");
        else setOff("refused");
      }
      return null;
    } finally {
      // The microphone is off before anything is sent.
      mine.drop.abort();
      recording.current = null;
    }
  };

  const start = async () => {
    if (recording.current || step !== "ready" || isBlocked) return;
    setTrouble(null);
    onUnused?.(false);
    const blob = await record();
    if (!blob) return setStep("ready");
    if (blob.size === 0) {
      setTrouble("empty");
      return setStep("ready");
    }
    setStep("writing");
    const { signal } = (sending.current = new AbortController());
    try {
      const reply = await send(blob, signal);
      if (signal.aborted) return;
      if (heard.current(reply).isEmpty) setTrouble("empty");
    } catch {
      if (signal.aborted) return;
      setTrouble("failed");
    }
    sending.current = null;
    setStep("ready");
  };

  if (off) return <p role="status">{OFF[off]}</p>;
  return (
    <section className={styles.voice} aria-label="Voice note">
      {step === "recording" && (
        <div className={styles.recording}>
          <span role="timer">0:{String(seconds).padStart(2, "0")} of 0:{NOTE_SECONDS}</span>
          <div ref={bar} className={styles.level} aria-hidden="true"><span /></div>
        </div>
      )}
      <Button
        tone="plain"
        busy={step === "asking" || step === "writing" || (step === "recording" && !isSettled)}
        onClick={step === "recording" ? () => recording.current?.stop.abort() : () => void start()}
      >
        {step === "recording" ? "Stop" : step === "writing" ? "Writing that down…" : "Say what you did"}
      </Button>
      <p role="status">{trouble && TROUBLE[trouble]}</p>
      <p className={styles.notice}>{VOICE_NOTE_TEXT}</p>
    </section>
  );
}
