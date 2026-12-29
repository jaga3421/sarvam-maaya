"use client";

import { type RefObject, useEffect, useRef } from "react";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { Timer } from "../live/CallView";
import { Coach } from "../live/Coach";
import styles from "../live/live.module.css";
import type { LiveCall } from "./useLiveTalk";

interface Props {
  call: LiveCall;
  /** When the next workout is, such as "today at 7:00 PM". */
  when: string | null;
  meter: RefObject<HTMLDivElement | null>;
  onMute: () => void;
  onHangUp: () => void;
  onAgain: () => void;
  onClose: () => void;
  backText?: string;
}

/** The live talk, over the whole chat. */
export function LiveTalk({ call, when, meter, onMute, onHangUp, onAgain, onClose, backText = "Back to the chat" }: Props) {
  const { phase, coach, you, end, isMuted, isWrappingUp, startedAt } = call;
  const back = useRef<HTMLButtonElement>(null);
  const isOver = phase === "over";
  // "End call" is gone, and with it the focus.
  useEffect(() => {
    if (isOver) back.current?.focus();
  }, [isOver]);

  return (
    <main className={`${styles.dark} ${styles.call}`}>
      <div className={styles.bar}>
        <FocusHeading>Maaya, your gym buddy</FocusHeading>
        {phase === "live" && (
          <p className={styles.timer}>
            {isWrappingUp && <span role="status">Wrapping up</span>}
            <Timer since={startedAt} />
          </p>
        )}
      </div>
      <Coach meter={meter} isRinging={phase === "starting"} />
      <div className={styles.said} role="log">
        {you && !isOver && <p className={styles.you}>You: {you}</p>}
        <p className={styles.line}>{isOver ? end : phase === "starting" ? "Calling Maaya…" : coach}</p>
      </div>
      <div className={styles.answers}>
        {when && phase === "live" && (
          <section className={styles.about} aria-label="Your next workout">
            <p>Your next workout</p>
            <p key={when} role="status"><strong>{when.charAt(0).toUpperCase() + when.slice(1)}</strong></p>
          </section>
        )}
        <div className={styles.pair}>
          {isOver ? (
            <>
              <button type="button" className={styles.option} onClick={onAgain}>Call again</button>
              <button ref={back} type="button" className={styles.end} onClick={onClose}>{backText}</button>
            </>
          ) : (
            <>
              {phase === "live" && (
                <button type="button" className={`${styles.option} ${styles.mute}`} aria-pressed={isMuted} onClick={onMute}>Mute</button>
              )}
              <button type="button" className={styles.end} onClick={onHangUp}>End call</button>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
