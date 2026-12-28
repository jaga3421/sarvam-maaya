"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { useSettled } from "@/components/ui/useSettled";
import { painText } from "@/domain/safety";
import { type Problem, problemOf } from "../home/useHome";
import type { Pain } from "./PainQuestions";
import { holdSignIn, openSignInAfterAdvice } from "../sign-in-page";
import { ReportNote } from "./ReportNote";
import { useReportState } from "./send";
import styles from "./pain.module.css";

interface Props {
  pain: Pain;
  onClose: () => void;
  /** Skips the workout of today. Null when there is none to skip. */
  onStop: (() => Promise<void>) | null;
}

/** What to do now, over the whole screen. The words are fixed and need no connection. */
export function PainAdvice({ pain: { area, urgent }, onClose, onStop }: Props) {
  // The advice takes the place of "Continue", and a second tap there must not close it unread.
  const report = useReportState();
  const isSaved = report === "saved";
  const isSettled = useSettled("advice");
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  useEffect(() => holdSignIn(), []);
  useEffect(() => {
    if (report === "signedOut") openSignInAfterAdvice();
  }, [report]);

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
    // data-alone: the bars around the page are not there meanwhile.
    <main data-alone className={`${styles.advice} ${urgent ? styles.urgent : ""}`}>
      <FocusHeading>{urgent ? "Get help now" : "Take care of it"}</FocusHeading>
      <p role="alert">{painText(area, urgent, isSaved)}</p>
      <ReportNote />
      <div>
        {problem && <ErrorNote error={problem} />}
        {urgent ? (
          <>
            <a href="tel:112" className={styles.dial}>
              Call 112
            </a>
            <Button tone="plain" busy={!isSettled} onClick={onClose}>
              Close
            </Button>
          </>
        ) : onStop ? (
          <>
            <Button onClick={onClose} busy={!isSettled} disabled={isBusy}>
              Continue without that move
            </Button>
            <Button tone="plain" busy={isBusy || !isSettled} busyText={isBusy ? "Saving…" : undefined} onClick={() => void stop()}>
              Stop for today
            </Button>
          </>
        ) : (
          <Button busy={!isSettled} onClick={onClose}>Okay</Button>
        )}
      </div>
    </main>
  );
}
