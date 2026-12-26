"use client";

import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { useSettled } from "@/components/ui/useSettled";
import type { CallCard, HomeView, WorkoutCard, WorkoutView } from "@/contracts/calls";
import { URGENT_TEXT } from "@/domain/safety";
import { CallCoach, GoHome } from "./actions";
import { problemOf, type Problem } from "../home/useHome";
import { type Trouble, useTrouble } from "../outbox";
import { ReportNote } from "../pain/ReportNote";
import styles from "./live.module.css";
import { useApi } from "../useApi";
import { StartWorkout } from "../workout/StartWorkout";
import { canTrain, type LiveState } from "./state";

const TITLES: Record<(LiveState & { view: "ended" })["how"], string> = {
  finished: "Call ended",
  lost: "The call dropped.",
  missed: "You missed this call.",
  closed: "This call has ended.",
  elsewhere: "A call is already on.",
};

interface Props {
  state: LiveState & { view: "ended" };
  /** An urgent report was made in this call. Nothing here may invite the person to train, also before the server knows. */
  isStopped: boolean;
  /** The person wants the live call again, so the next one is asked for here. */
  isAgain: boolean;
  reload: () => void;
  onStart: (workout: WorkoutView) => void;
}

const TROUBLE: Record<Exclude<Trouble, "none">, string> = {
  trying: "This call and your answers are not saved yet. Keep this page open. We will keep trying.",
  lost: "This call and your answers could not be saved.",
};

export function Ended({ state: { how, call, home, note }, isStopped, isAgain, reload, onStart }: Props) {
  // A second call can be asked for only once its workout is closed, which it is after a log or a skip.
  const kind = call.kind === "post_workout" ? "post_workout" : "pre_workout";
  const isSettled = useSettled("ended");
  const trouble = useTrouble();
  // Only after that does the server take a new call.
  const isSaved = home !== null && (call.state === "completed" || call.state === "failed");
  const isHere = how === "finished" || how === "lost";
  const isReady = !isStopped && (how === "finished" || how === "lost") && call.kind !== "post_workout" && canTrain(call.workout);
  return (
    <main className={styles.after}>
      <FocusHeading>{isAgain && !isStopped ? "Trying the live call again" : TITLES[how]}</FocusHeading>
      <div role="status">{isHere && trouble !== "none" && <Banner tone="warn"><p>{TROUBLE[trouble]}</p></Banner>}</div>
      <ReportNote />
      {how === "lost" && trouble === "none" && <p>Anything you agreed is saved.</p>}
      {how === "elsewhere" && <p>It may be open in another window or on another device.</p>}
      {isStopped ? (
        <div className={styles.outcome}>
          <p>Your workout is stopped. Rest now, and do not train today.</p>
          <p>{URGENT_TEXT}</p>
          <a href="tel:112" className={styles.dial}>Call 112</a>
        </div>
      ) : isHere && <Outcome call={call} home={home} note={note} />}
      <div
        className={styles.afterActions}
        role="group"
        aria-label="What next"
        // These take the place of "End call", so the second half of a double tap lands here.
        aria-disabled={!isSettled || undefined}
        onClickCapture={(event) => {
          if (isSettled) return;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {isReady && <StartWorkout workout={call.workout} onStart={onStart} tone={how === "lost" ? "plain" : "main"} />}
        {(how === "lost" || isAgain) && !isStopped && <CallCoach kind={kind} isAsked={isAgain && isSaved}>Call again</CallCoach>}
        {how === "missed" && <CallCoach kind={kind}>Call coach now</CallCoach>}
        {how === "elsewhere" && <EndIt callId={call.id} onEnded={reload} />}
        <GoHome isMain={(how === "finished" && !isReady) || how === "closed"} />
      </div>
    </main>
  );
}

/** The first move that comes again with another target than in the workout this call was about. */
function whatIsNew({ moves }: WorkoutCard, { next, upcoming }: HomeView) {
  const later = [...(next ? [next] : []), ...upcoming];
  for (const { name, target } of moves) {
    const again = later.flatMap((workout) => workout.moves).find((move) => move.name === name);
    if (again && again.target !== target) return again;
  }
  return null;
}

function Outcome({ call: { kind, workout }, home, note }: { call: CallCard; home: HomeView | null; note?: string }) {
  const isOver = kind === "post_workout" || workout.state === "skipped";
  const next = home?.next;
  const changed = kind === "post_workout" && home ? whatIsNew(workout, home) : null;
  return (
    <div className={styles.outcome}>
      {workout.state === "skipped" && <p>Workout skipped.</p>}
      {!isOver && (note ? <p>{note}</p> : <p>Workout: <strong>{workout.when}</strong></p>)}
      {isOver && next && <p>Next workout: <strong>{next.when}</strong></p>}
      {changed && <p>Next time: <strong>{changed.name}, {changed.target}</strong></p>}
    </div>
  );
}

function EndIt({ callId, onEnded }: { callId: string; onEnded: () => void }) {
  const api = useApi();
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
