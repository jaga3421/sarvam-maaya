"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Sheet, useKeepSheetOpen } from "@/components/ui/Sheet";
import type { HomeView } from "@/contracts/calls";
import type { PlanDraft } from "@/contracts/documents";
import { FromPhoto } from "../documents/FromPhoto";
import { type Problem, problemOf } from "../home/useHome";
import styles from "./own-plan.module.css";
import { useApi } from "../useApi";

interface Props {
  isOwn: boolean;
  /** Takes the focus when it appears, after the review that was in its place. */
  takesFocus?: boolean;
  /** Show it in a PlanReview. */
  onDraft: (draft: PlanDraft) => void;
  /** Maaya's plan is back. */
  onBack: (home: HomeView) => void;
}

/** Reads a plan from paper, and goes back to Maaya's. */
export function OwnPlan({ isOwn, takesFocus = false, onDraft, onBack }: Props) {
  const [isAsking, setAsking] = useState(false);
  const part = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (takesFocus) part.current?.focus();
  }, [takesFocus]);
  return (
    <div ref={part} tabIndex={-1} className={styles.part}>
      <p>{isOwn ? "You use your own plan. A new photo replaces it." : "Do you have a workout plan on paper? Take a photo of it, and use it here."}</p>
      <FromPhoto kind="plan" onDraft={(draft) => draft.kind === "plan" && onDraft(draft)} />
      {isOwn && <Button tone="plain" onClick={() => setAsking(true)}>Go back to Maaya’s plan</Button>}
      <Sheet open={isAsking} title="Go back to Maaya’s plan?" onClose={() => setAsking(false)}>
        {isAsking && <GoBack onKeep={() => setAsking(false)} onBack={(home) => { setAsking(false); onBack(home); }} />}
      </Sheet>
    </div>
  );
}

function GoBack({ onKeep, onBack }: { onKeep: () => void; onBack: (home: HomeView) => void }) {
  const api = useApi();
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  useKeepSheetOpen(isBusy);
  const go = async () => {
    setBusy(true);
    setProblem(null);
    try {
      onBack((await api.dropPlan()).home);
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  };
  return (
    <>
      <p>We delete your own plan. To use it again, you need a photo of it again.</p>
      {problem && <ErrorNote error={problem} />}
      <Button disabled={isBusy} onClick={onKeep}>Keep my own plan</Button>
      <Button tone="plain" busy={isBusy} busyText="Changing…" onClick={() => void go()}>Use Maaya’s plan</Button>
    </>
  );
}
