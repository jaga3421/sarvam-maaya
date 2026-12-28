"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useKeepSheetOpen } from "@/components/ui/Sheet";
import type { HomeView, WorkoutCard } from "@/contracts/calls";
import { ApiError } from "../api";
import { useApi } from "../useApi";
import { Closed } from "./ChangeTime";
import { type Problem, problemOf } from "./useHome";

interface SkipProps { workout: WorkoutCard; onKeep: () => void; onSaved: (home: HomeView) => void; onStale: () => void }

/** What is inside the sheet that asks before a workout is skipped. */
export function SkipSheet({ workout, onKeep, onSaved, onStale }: SkipProps) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isClosed, setClosed] = useState(false);
  useKeepSheetOpen(busy);

  const skip = async () => {
    setBusy(true);
    setProblem(null);
    try {
      onSaved((await api.decide(workout.id, { action: "skip" })).home);
    } catch (error) {
      setBusy(false);
      setProblem(problemOf(error));
      if (!(error instanceof ApiError) || error.code !== "WORKOUT_CLOSED") return;
      setClosed(true);
      onStale();
    }
  };

  if (isClosed && problem) return <Closed problem={problem} onClose={onKeep} />;

  return (
    <>
      <p>Your streak starts again.</p>
      {problem && <ErrorNote error={problem} />}
      <Button onClick={onKeep} disabled={busy}>
        Keep it
      </Button>
      <Button tone="danger" busy={busy} busyText="Skipping…" onClick={() => void skip()}>
        Skip it
      </Button>
    </>
  );
}
