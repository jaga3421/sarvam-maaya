"use client";

import { type ReactNode, useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import { useSettled } from "@/components/ui/useSettled";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { DraftEntry } from "@/contracts/logs";
import type { OpenLog, Proposal } from "@/contracts/talk";
import type { Decision } from "@/domain/schedule";
import type { Id } from "@/domain/types";
import { ApiError } from "../api";
import { TalkNow } from "../home/TalkNow";
import { type Problem, problemOf } from "../home/useHome";
import { readSuggestion, sayMoved } from "../home/words";
import { useApi } from "../useApi";
import { clearProgress } from "../workout/storage";
import styles from "./cards.module.css";
import { LogCard } from "./LogCard";

export interface ProposalNews { kind: "logged" | "moved" | "skipped"; home: HomeView; text: string }
const SAVE_FIRST = "Save your sets first, or they are lost.";
const CHANGED = "Your plan has changed already. You can see it on your home page.";

interface Props {
  proposal: Proposal; workout: WorkoutView | null;
  onDone: (news: ProposalNews) => void; onGone: () => void;
  /** The server has another plan than this page, for example because an answer got lost. */
  onStale: () => void;
  /** The workout whose sets are on another card and not saved yet. */
  unsavedId: Id | null;
  /** `unknown`: moves that were heard and still have no name. */
  onChange: (log: OpenLog, unknown: DraftEntry[]) => void;
}

/** What Maaya offers to do. Nothing happens before the tap on its first button. */
export function ProposalCard({ proposal, workout, unsavedId, onDone, onGone, onStale, onChange }: Props) {
  // A second tap was meant for what stood here before.
  const place = `${styles.card} ${useSettled("card") ? "" : styles.settling}`;
  switch (proposal.kind) {
    case "log":
      return workout
        ? <LogCard className={place} proposal={proposal} workout={workout} onDone={onDone} onGone={onGone} onStale={onStale} onChange={onChange} />
        : <Skeleton height="10rem" />;
    case "move":
      return (
        <Ask className={place} title={`Move your workout to ${proposal.when}?`} yes="Yes, move it" workoutId={proposal.workoutId} hasUnsaved={unsavedId === proposal.workoutId}
          decision={{ action: "move", to: proposal.to }} onDone={onDone} onGone={onGone} onStale={onStale} />
      );
    case "skip":
      return (
        <Ask className={place} title="Skip today’s workout?" yes="Yes, skip it" workoutId={proposal.workoutId} hasUnsaved={unsavedId === proposal.workoutId}
          decision={{ action: "skip" }} onDone={onDone} onGone={onGone} onStale={onStale} />
      );
    case "call":
      return (
        <Frame className={place} title="Maaya can call you now.">
          {/* The server knows about the consent. Without one this button asks for it. */}
          <TalkNow kind={proposal.call} hasConsent onChange={() => {}}>Call me</TalkNow>
          <Button tone="plain" onClick={onGone}>Not now</Button>
        </Frame>
      );
  }
}

function Frame({ title, className, children }: { title: string; className: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className={className} aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

interface AskProps extends Pick<Props, "onDone" | "onGone" | "onStale"> { className: string; title: string; yes: string; workoutId: string; decision: Decision; hasUnsaved?: boolean }

/** Another time, or no workout. */
function Ask({ className, title, yes, workoutId, decision, hasUnsaved = false, onDone, onGone, onStale }: AskProps) {
  const api = useApi();
  const [saving, setSaving] = useState<Decision | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [isStopped, setStopped] = useState(false);

  const send = async (wanted: Decision) => {
    // A workout that has moved away or was skipped takes no sets any more.
    setStopped(hasUnsaved);
    if (hasUnsaved) return;
    setSaving(wanted);
    setProblem(null);
    setSuggestion(null);
    try {
      const { home, ...result } = await api.decide(workoutId, wanted);
      if (wanted.action !== "skip") return onDone({ kind: "moved", home, text: sayMoved(result, home.timeZone) });
      clearProgress(workoutId);
      onDone({ kind: "skipped", home, text: "Okay, no workout today. See you at the next one." });
    } catch (error) {
      const { code, details } = error instanceof ApiError ? error : {};
      if (code === "WORKOUT_CLOSED") {
        // The skip had worked. A workout that was begun meanwhile keeps its sets.
        if (wanted.action === "skip" && details?.from === "skipped") clearProgress(workoutId);
        onStale();
      }
      setProblem(code === "WORKOUT_CLOSED" ? { message: CHANGED, retryable: false, code } : problemOf(error));
      setSuggestion(code === "TIME_PAST" && readSuggestion(details?.suggestion) ? String(details?.suggestion) : null);
      setSaving(null);
    }
  };
  const other = readSuggestion(suggestion);
  // The same tap again can only help after a lost connection and the like.
  const isOver = problem !== null && !problem.retryable;
  return (
    <Frame className={className} title={title}>
      <div role="alert">{isStopped && hasUnsaved && <p className={styles.stop}>{SAVE_FIRST}</p>}</div>
      {problem && <ErrorNote error={problem} onRetry={() => void send(decision)} />}
      {other && <Button onClick={() => void send(other)}>Yes, {suggestion}</Button>}
      {!problem && <Button busy={saving !== null} busyText="Saving…" onClick={() => void send(decision)}>{yes}</Button>}
      <Button tone="plain" disabled={saving !== null} onClick={onGone}>{isOver && !other ? "Okay" : "No"}</Button>
    </Frame>
  );
}
