"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Stepper, type StepperValue } from "@/components/ui/Stepper";
import type { WorkoutView } from "@/contracts/calls";
import type { Mistake } from "@/domain/types";
import { type Problem, problemOf } from "../home/useHome";
import { Report, type ReportLine, type ReportWords } from "./Report";
import { simulatedSet } from "./simulated-set";
import { useApi } from "../useApi";

export interface SetWords {
  reps: string; shallow: string; sagging: string; send: string; sending: string; wrong: string; none: string; loading: string;
  report: ReportWords & { name: string; set: string; before: string; after: string; nothing: string };
}

const MOST = 200;
const PUSH_UP = "push_up";

type Shown = Pick<Mistake, "fault" | "state"> & { rate: number };
const say = (mistake: Shown | null | undefined, nothing: string): string =>
  mistake ? `${mistake.fault}, ${mistake.state}, ${Number(mistake.rate.toFixed(2))}` : nothing;

export function SetTest({ words }: { words: SetWords }) {
  const api = useApi();
  const [workout, setWorkout] = useState<WorkoutView | null | undefined>(undefined);
  const [reps, setReps] = useState<StepperValue>(10);
  const [shallow, setShallow] = useState<StepperValue>(3);
  const [sagging, setSagging] = useState<StepperValue>(0);
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [report, setReport] = useState<ReportLine[] | null>(null);

  useEffect(() => {
    let isShown = true;
    api.getLive().then((live) => isShown && setWorkout(live.workout), (error) => isShown && setProblem(problemOf(error)));
    return () => void (isShown = false);
  }, [api]);

  const move = workout?.items.find((item) => item.exerciseId === PUSH_UP);
  const send = async () => {
    const isCount = (value: StepperValue, most: number): value is number =>
      typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= most;
    setProblem(null);
    if (!isCount(reps, MOST) || reps < 1 || !isCount(shallow, reps) || !isCount(sagging, reps)) {
      return setProblem({ message: words.wrong, retryable: false });
    }
    setBusy(true);
    try {
      const { mistake, workout: after } = await api.sendSet(workout!.id, simulatedSet({ reps, shallow, sagging }, {
        id: crypto.randomUUID(), workoutId: workout!.id, move: move!, now: new Date().toISOString(),
      }));
      const { focus } = workout!;
      const r = words.report;
      setReport([
        [r.set, `${reps}, ${shallow}, ${sagging}`],
        [r.before, say(focus?.exerciseId === PUSH_UP ? focus : null, r.nothing)],
        [r.after, say(mistake && { ...mistake, rate: mistake.latestRate }, r.nothing)],
      ]);
      setWorkout(after);
    } catch (error) {
      setProblem(problemOf(error));
    }
    setBusy(false);
  };

  return (
    <>
      {workout === undefined && !problem && <p>{words.loading}</p>}
      {workout !== undefined && !move && <p>{words.none}</p>}
      {move && (
        <>
          <Stepper label={words.reps} value={reps} min={1} max={MOST} onChange={setReps} />
          <Stepper label={words.shallow} value={shallow} min={0} max={MOST} onChange={setShallow} />
          <Stepper label={words.sagging} value={sagging} min={0} max={MOST} onChange={setSagging} />
          <Button busy={isBusy} busyText={words.sending} onClick={() => void send()}>{words.send}</Button>
        </>
      )}
      {problem && <ErrorNote error={problem} />}
      {report && <Report name={words.report.name} lines={report} words={words.report} />}
    </>
  );
}
