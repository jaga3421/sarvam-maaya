"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FocusHeading } from "@/components/ui/FocusHeading";
import type { CallCard, HomeView, WorkoutView } from "@/contracts/calls";
import { api } from "../api";
import { CallCoach, GoHome } from "./actions";
import { problemOf, type Problem } from "../home/useHome";
import styles from "./live.module.css";
import { StartWorkout } from "../workout/StartWorkout";
import { canTrain, type LiveState } from "./state";

const TITLES: Record<(LiveState & { view: "ended" })["how"], string> = {
  finished: "Call ended",
  lost: "The call dropped.",
  missed: "You missed this call.",
  closed: "This call has ended.",
  elsewhere: "A call is already on.",
};

interface Props { state: LiveState & { view: "ended" }; reload: () => void; onStart: (workout: WorkoutView) => void }

export function Ended({ state: { how, call, home }, reload, onStart }: Props) {
  // A second call can be asked for only once its workout is closed, which it is after a log or a skip.
  const kind = call.kind === "post_workout" ? "post_workout" : "pre_workout";
  const isReady = (how === "finished" || how === "lost") && call.kind !== "post_workout" && canTrain(call.workout);
  return (
    <main className={styles.after}>
      <FocusHeading>{TITLES[how]}</FocusHeading>
      {how === "lost" && <p>Anything you agreed is saved.</p>}
      {how === "elsewhere" && <p>It may be open in another window or on another device.</p>}
      {(how === "finished" || how === "lost") && <Outcome call={call} home={home} />}
      <div className={styles.afterActions}>
        {isReady && <StartWorkout workout={call.workout} onStart={onStart} tone={how === "lost" ? "plain" : "main"} />}
        {how === "lost" && <CallCoach kind={kind}>Call again</CallCoach>}
        {how === "missed" && <CallCoach kind={kind}>Call coach now</CallCoach>}
        {how === "elsewhere" && <EndIt callId={call.id} onEnded={reload} />}
        <GoHome isMain={(how === "finished" && !isReady) || how === "closed"} />
      </div>
    </main>
  );
}

function Outcome({ call: { kind, workout }, home }: { call: CallCard; home: HomeView | null }) {
  const isOver = kind === "post_workout" || workout.state === "skipped";
  const next = home?.next;
  return (
    <div className={styles.outcome}>
      {workout.state === "skipped" && <p>Workout skipped.</p>}
      {!isOver && <p>Workout: <strong>{workout.when}</strong></p>}
      {isOver && next && <p>Next workout: <strong>{next.when}</strong></p>}
    </div>
  );
}

function EndIt({ callId, onEnded }: { callId: string; onEnded: () => void }) {
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const end = async () => {
    setBusy(true);
    try {
      await api.finish(callId, { by: "user", seconds: 0 });
      onEnded();
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  };
  return (
    <>
      {problem && <ErrorNote error={problem} />}
      <Button tone="plain" busy={isBusy} busyText="Ending…" onClick={() => void end()}>
        End that call
      </Button>
    </>
  );
}
