"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { painText } from "@/domain/safety";
import { type Problem, problemOf } from "../home/useHome";
import type { Pain } from "./PainQuestions";
import styles from "./pain.module.css";

interface Props {
  pain: Pain;
  onClose: () => void;
  /** Skips the workout of today. Null when there is none to skip. */
  onStop: (() => Promise<void>) | null;
}

/** What to do now, over the whole screen. The words are fixed and need no connection. */
export function PainAdvice({ pain: { area, urgent }, onClose, onStop }: Props) {
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const stop = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await onStop?.();
      onClose();
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  };

  return (
    <main className={`${styles.advice} ${urgent ? styles.urgent : ""}`}>
      <FocusHeading>{urgent ? "Get help now" : "Take care of it"}</FocusHeading>
      <p role="alert">{painText(area, urgent)}</p>
      <div>
        {problem && <ErrorNote error={problem} />}
        {urgent ? (
          <>
            <a href="tel:112" className={styles.dial}>
              Call 112
            </a>
            <Button tone="plain" onClick={onClose}>
              Close
            </Button>
          </>
        ) : onStop ? (
          <>
            <Button onClick={onClose} disabled={isBusy}>
              Continue without that move
            </Button>
            <Button tone="plain" busy={isBusy} busyText="Saving…" onClick={() => void stop()}>
              Stop for today
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Okay</Button>
        )}
      </div>
    </main>
  );
}
