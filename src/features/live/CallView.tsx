"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import { FocusHeading } from "@/components/ui/FocusHeading";
import type { CallCard } from "@/contracts/calls";
import type { Choice } from "@/contracts/script";
import { isPhoneApp } from "../push/phone";
import { Coach } from "./Coach";
import styles from "./live.module.css";
import { sayNotLive } from "./not-live";
import type { Talk } from "./useCall";

interface Props {
  call: CallCard;
  /** What changed about the workout during the call. */
  news: string;
  talk: Talk;
  meter: RefObject<HTMLDivElement | null>;
  onChoose: (choice: Choice) => void;
  onHurts: () => void;
  onMute: () => void;
  onHangUp: () => void;
  /** Ends this call and asks for a new one. */
  onTryLive: () => void;
}

/** "Something hurts" has its own button during the whole call. */
const isShown = ({ effect }: Choice): boolean => effect?.kind !== "pain";

export function CallView({ call, news, talk, meter, onChoose, onHurts, onMute, onHangUp, onTryLive }: Props) {
  const { isLive, isMuted, step, coach, you, isActing, isWrappingUp, startedAt, problem } = talk;
  // The buttons are not `disabled` while one of them works, so that the focus finds its way back to it. The engine
  // ignores a second tap.
  const said = useRef<HTMLParagraphElement>(null);

  // The tapped button is gone with its step. Without this, a keyboard would start again at the top of the page.
  useEffect(() => {
    if (document.activeElement === document.body) said.current?.focus({ preventScroll: true });
  }, [step]);

  return (
    <main className={`${styles.dark} ${styles.call}`}>
      <div className={styles.bar}>
        <FocusHeading>Maaya, your coach</FocusHeading>
        <p className={styles.timer}>
          {isWrappingUp && <span role="status">Wrapping up</span>}
          <Timer since={startedAt} />
        </p>
      </div>
      {!isLive && <NotLive talk={talk} onTryLive={onTryLive} />}
      <Coach meter={meter} />

      <div className={styles.said} role="log">
        {you && <p className={styles.you}>You: {you}</p>}
        <p ref={said} tabIndex={-1} className={styles.line}>{coach}</p>
      </div>

      <div className={styles.answers}>
        <p role="alert" className={styles.problem}>{problem}</p>
        {step && step.choices.length > 0 && (
          <div className={styles.choices} role="group" aria-label="Your answer">
            {step.choices.filter(isShown).map((choice) => (
              <button key={choice.label} type="button" className={styles.option} aria-disabled={isActing} onClick={() => onChoose(choice)}>
                {choice.label}
              </button>
            ))}
          </div>
        )}
        <section className={styles.about} aria-label="This workout">
          <p>{call.kind === "post_workout" ? "About your workout" : "Your workout"}</p>
          <p key={call.workout.startAt + call.workout.state} className={news ? styles.flip : undefined} role="status">
            <strong>{news || call.workout.when.charAt(0).toUpperCase() + call.workout.when.slice(1)}</strong>
          </p>
        </section>
        <div className={styles.pair}>
          {isLive && (
            <button type="button" className={`${styles.option} ${styles.mute}`} aria-pressed={isMuted} onClick={onMute}>
              Mute
            </button>
          )}
          <button type="button" className={styles.option} aria-disabled={isActing} onClick={onHurts}>
            Something hurts
          </button>
          <button type="button" className={styles.end} onClick={onHangUp}>
            End call
          </button>
        </div>
      </div>
    </main>
  );
}

function NotLive({ talk: { mic, fallback, language }, onTryLive }: { talk: Talk; onTryLive: () => void }) {
  const isRefused = mic === "denied" || mic === "missing";
  const { lang, text, again } = sayNotLive(isRefused ? "mic" : fallback, language);
  return (
    <div className={styles.note}>
      {isRefused ? (
        <details>
          <summary lang={lang}>{text}</summary>
          <p>{isPhoneApp() ? "Open the settings of your phone: Apps, Maaya, Permissions, Microphone."
            : "On iPhone: Settings, Apps, your browser, Microphone. On Android: tap the icon beside the address."}</p>
        </details>
      ) : <p role="status" lang={lang}>{text}</p>}
      {again && <button type="button" lang={lang} className={styles.option} onClick={onTryLive}>{again}</button>}
    </div>
  );
}

export function Timer({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return <span role="timer">{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}</span>;
}
