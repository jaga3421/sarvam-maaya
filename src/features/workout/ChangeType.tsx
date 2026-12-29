"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useKeepSheetOpen } from "@/components/ui/Sheet";
import type { WorkoutView } from "@/contracts/calls";
import type { WorkoutType } from "@/domain/types";
import { ApiError } from "../api";
import { type Problem, problemOf } from "../home/useHome";
import { TYPE_NAMES } from "../home/kind-words";
import { hasBegun } from "./progress";
import { readProgress } from "./storage";
import { useApi } from "../useApi";

const TYPES: WorkoutType[] = ["calisthenics", "yoga", "resistance"];

export const NEEDS_WEIGHTS = "For weights you need dumbbells, a band, filled bottles or a gym.";

interface Props {
  workout: Pick<WorkoutView, "id" | "type">;
  /** `isAsAsked` is false when the server chose another type, which this sheet then explains. */
  onChanged: (workout: WorkoutView, isAsAsked: boolean) => void;
  /** A set was saved elsewhere, or the workout was closed. Looks which one it was. */
  onStale: () => Promise<void>;
}

/** The three kinds of workout, for a sheet. */
export function ChangeType({ workout, onChanged, onStale }: Props) {
  const api = useApi();
  const [busy, setBusy] = useState<WorkoutType | null>(null);
  useKeepSheetOpen(busy !== null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isRefused, setRefused] = useState(false);

  const choose = async (type: WorkoutType) => {
    // The sets of another tab may not be on the server yet.
    if (hasBegun(readProgress(workout.id))) {
      return setProblem({ message: "You have begun this workout in another tab, so its type cannot change any more.", retryable: false });
    }
    setBusy(type);
    setProblem(null);
    setRefused(false);
    try {
      const changed = await api.changeType(workout.id, { type });
      // Without anything to lift, the server gives calisthenics instead.
      setRefused(changed.type !== type);
      onChanged(changed, changed.type === type);
    } catch (error) {
      if (error instanceof ApiError && error.code === "WORKOUT_CLOSED") {
        // A closed workout takes this sheet away. In an open one only a saved set is in the way.
        await onStale();
        setProblem({ message: "A set is already saved, so the type cannot change any more.", retryable: false });
      } else setProblem(problemOf(error));
    }
    setBusy(null);
  };

  return (
    <>
      {TYPES.map((type) => (
        <Button key={type} tone="plain" busy={busy === type} busyText="Changing…" disabled={busy !== null || type === workout.type} onClick={() => void choose(type)}>
          {type === workout.type ? `${TYPE_NAMES[type]} (now)` : TYPE_NAMES[type]}
        </Button>
      ))}
      <div role="status">{isRefused && <p>{NEEDS_WEIGHTS} You told us you have none, so this is {TYPE_NAMES[workout.type].toLowerCase()}.</p>}</div>
      {problem && <ErrorNote error={problem} />}
    </>
  );
}
