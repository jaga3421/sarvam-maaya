"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import type { WorkoutCard, WorkoutView } from "@/contracts/calls";
import { type Problem, problemOf } from "../home/useHome";
import { useApi } from "../useApi";

interface Props { workout: WorkoutCard; tone: "main" | "plain"; onStart: (workout: WorkoutView) => void }

/** Opens the workout inside /app/live. Home has a link instead. */
export function StartWorkout({ workout: { id, state }, tone, onStart }: Props) {
  const api = useApi();
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const start = async () => {
    setBusy(true);
    setProblem(null);
    try {
      onStart(await api.getWorkout(id));
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  };
  return (
    <>
      {problem && <ErrorNote error={problem} />}
      <Button tone={tone} busy={isBusy} busyText="Opening…" onClick={() => void start()}>
        {state === "in_progress" ? "Continue workout" : "Start workout"}
      </Button>
    </>
  );
}
