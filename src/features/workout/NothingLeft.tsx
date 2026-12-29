"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FocusHeading } from "@/components/ui/FocusHeading";
import type { Id } from "@/domain/types";
import { type Problem, problemOf } from "../home/useHome";
import { useApi } from "../useApi";
import styles from "./workout.module.css";

/** Every move that is left would load what hurts, and no set was done. The words are fixed. `isOpen`: the server still has the workout open. */
export function NothingLeft({ workoutId, isOpen }: { workoutId: Id; isOpen: boolean }) {
  const api = useApi();
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const rest = async () => {
    setBusy(true);
    setProblem(null);
    try {
      if (isOpen) await api.stop(workoutId);
      // A whole new page, as with every way out of here.
      window.location.assign("/app/home");
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  };
  return (
    <main className={styles.view}>
      <div className={styles.body}>
        <FocusHeading>That is all for today</FocusHeading>
        <p className={styles.cue}>No move is left today that spares the place that hurts. Rest now. That is the right thing to do.</p>
      </div>
      <div className={styles.bottom}>
        {problem && <ErrorNote error={problem} />}
        <div className={styles.main}><Button className={styles.go} busy={isBusy} onClick={() => void rest()}>Rest today</Button></div>
      </div>
    </main>
  );
}
