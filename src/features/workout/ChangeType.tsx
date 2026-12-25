"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useKeepSheetOpen } from "@/components/ui/Sheet";
import type { WorkoutView } from "@/contracts/calls";
import type { WorkoutType } from "@/domain/types";
import { api, ApiError } from "../api";
import { type Problem, problemOf } from "../home/useHome";

const TYPES: { type: WorkoutType; label: string }[] = [
  { type: "calisthenics", label: "Calisthenics" }, { type: "yoga", label: "Yoga" }, { type: "resistance", label: "Resistance" },
];

interface Props {
  workout: WorkoutView;
  /** `isAsAsked` is false when the server chose another type, which this sheet then explains. */
  onChanged: (workout: WorkoutView, isAsAsked: boolean) => void;
  /** A set was saved elsewhere, or the workout was closed. */
  onStale: () => void;
}

/** The three kinds of workout, for a sheet. */
export function ChangeType({ workout, onChanged, onStale }: Props) {
  const [busy, setBusy] = useState<WorkoutType | null>(null);
  useKeepSheetOpen(busy !== null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isRefused, setRefused] = useState(false);

  const choose = async (type: WorkoutType) => {
    setBusy(type);
    setProblem(null);
    setRefused(false);
    try {
      const changed = await api.changeType(workout.id, { type });
      // Without anything to lift, the server gives calisthenics instead.
      setRefused(changed.type !== type);
      onChanged(changed, changed.type === type);
    } catch (error) {
      setProblem(problemOf(error));
      if (error instanceof ApiError && error.code === "WORKOUT_CLOSED") onStale();
    }
    setBusy(null);
  };

  return (
    <>
      {TYPES.map(({ type, label }) => (
        <Button key={type} tone="plain" busy={busy === type} busyText="Changing…" disabled={busy !== null || type === workout.type} onClick={() => void choose(type)}>
          {type === workout.type ? `${label} (now)` : label}
        </Button>
      ))}
      <div role="status">{isRefused && <p>Resistance needs dumbbells, a band or filled bottles. You told us you have none, so this is {workout.type}.</p>}</div>
      {problem && <ErrorNote error={problem} />}
    </>
  );
}
