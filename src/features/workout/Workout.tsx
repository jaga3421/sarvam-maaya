"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { Sheet } from "@/components/ui/Sheet";
import { useSettled } from "@/components/ui/useSettled";
import type { MoveView, WorkoutView } from "@/contracts/calls";
import { unlockSound } from "@/live/sound";
import { useWakeLock } from "@/live/useWakeLock";
import { GoHome } from "../live/actions";
import { PainAdvice } from "../pain/PainAdvice";
import { type Pain, PainQuestions } from "../pain/PainQuestions";
import { sendPain } from "../pain/send";
import { TYPE_NAMES } from "../home/kind-words";
import { useApi } from "../useApi";
import { NothingLeft } from "./NothingLeft";
import { ChooseWeight } from "./ChooseWeight";
import { ChangeType } from "./ChangeType";
import { Move } from "./Move";
import { currentMove, type DoneSet, type DoneSets, hasBegun, lastSet, setsOf, weightOf } from "./progress";
import { Hold, Rest } from "./Timers";
import { useWorkout } from "./useWorkout";
import styles from "./workout.module.css";

interface Props {
  /** The mark of the signed-in person, for what must still reach the server later. */
  owner: string;
  workout: WorkoutView;
  /** After the last set, or "Finish" before that. `isHurt`: something hurt on the way. */
  onFinish: (workout: WorkoutView, done: DoneSets, isHurt: boolean) => void;
}

const amountOf = ({ reps, holdSeconds, eachSide }: MoveView): string =>
  `${holdSeconds === undefined ? `${reps} reps` : `${holdSeconds} seconds`}${eachSide ? " each side" : ""}`;

/**
 * Follows a workout move by move, for a phone that lies on the floor. It is a view of /app/live, so nothing in here
 * may use the router, a Link or the history. Give it the workout's ID as its key.
 */
export function Workout({ owner, workout: first, onFinish }: Props) {
  const { workout, progress, dispatch, save, problem, isLater, isResting, isOpen, accept, refresh, close } = useWorkout(owner, first);
  const [holdStart, setHoldStart] = useState<number | null>(null);
  const [asking, setAsking] = useState<"pain" | "type" | "weight" | null>(null);
  /** What was reported, and the move that was on then. The server may have taken it out of the list since. */
  const [pain, setPain] = useState<(Pain & { exerciseId: string }) | null>(null);
  /** The moves that hurt. They leave at once, also before the server has answered. */
  const [hurting, setHurting] = useState<string[]>([]);
  const [isStopped, setStopped] = useState(false);
  /** Kept from move to move. */
  const [isEnglish, setEnglish] = useState(false);
  /** Steps that were translated during this workout, by move. */
  const [translated, setTranslated] = useState<Record<string, MoveView["own"]>>({});
  const api = useApi();
  useWakeLock(isOpen && !isStopped);

  const { sets: savedSets } = workout;
  const items = workout.items.filter(({ exerciseId }) => !hurting.includes(exerciseId));
  const index = currentMove(items, progress);
  const move = items[index];
  // A move that was begun or skipped and then taken out still counts, so that the number never goes back.
  const gone = [...new Set([...Object.keys(progress.done), ...progress.skipped])].filter((id) => !items.some(({ exerciseId }) => exerciseId === id)).length;
  const count = move ? setsOf(progress, move.exerciseId).length : 0;
  // A rest belongs to the sets of one move, and goes with it when the move is taken out.
  const restUntil = count > 0 ? progress.restUntil : null;
  const view = [pain && "pain", move?.exerciseId, count, progress.firstSide, restUntil, holdStart].join();
  const isSettled = useSettled(view);
  const finish = () => onFinish({ ...workout, items }, progress.done, pain !== null || hurting.length > 0);

  const saveSet = (item: MoveView, amount: DoneSet) => {
    const weightKg = weightOf(progress, item);
    save(item, { ...amount, ...(weightKg !== null && { weightKg }) });
  };
  const held = (item: MoveView, seconds: number) => {
    setHoldStart(null);
    if (seconds < 1) return;
    if (item.eachSide && progress.firstSide === null) dispatch({ type: "side", seconds });
    else saveSet(item, { holdSeconds: Math.min(seconds, progress.firstSide ?? seconds) });
  };
  const startHold = () => {
    unlockSound();
    setHoldStart(Date.now());
  };
  const askPain = () => {
    setHoldStart(null);
    setAsking("pain");
  };

  const hasSets = Object.values(progress.done).some((sets) => sets.length > 0);
  /** Pain took out what was left, and there is nothing to log. */
  const isNothingLeft = !move && !hasSets && !isStopped && !isLater && !isResting && (hurting.length > 0 || (isOpen && workout.items.length === 0));
  // The report can close the workout before the last set got there. That set is still worth a log.
  const isOver = (isOpen || (hasSets && hurting.length > 0)) && !move && !pain && !isStopped && !isNothingLeft;
  const endOnce = useEffectEvent(finish);
  useEffect(() => {
    if (isOver) endOnce();
  }, [isOver]);

  if (pain) {
    return (
      <PainAdvice
        pain={pain}
        onClose={() => setPain(null)}
        onStop={async () => {
          // What was done is worth a log. Without a set there is nothing to save, and the day closes the workout.
          if (hasSets) finish();
          else setStopped(true);
        }}
      />
    );
  }
  if (isNothingLeft) return <NothingLeft workoutId={workout.id} isOpen={isOpen} />;
  if (isOver) return <main className={styles.view} aria-busy="true" />;
  if (!isOpen || isStopped) return <Closed workout={workout} isLater={isLater} isResting={isResting} isStopped={isStopped} />;
  if (!move) return <main className={styles.view} aria-busy="true" />;

  const { exerciseId, holdSeconds } = move;
  const skip = () => {
    setHoldStart(null);
    dispatch({ type: "skip", exerciseId });
  };
  const hurts = (
    <Button tone="quiet" onClick={askPain}>Something hurts</Button>
  );
  const always = (
    <div className={styles.always}>
      <Button tone="quiet" busy={!isSettled} onClick={skip}>Skip this move</Button>
      <div className={styles.low}>{hurts}</div>
    </div>
  );
  // Where the bar at the bottom holds only the main button, the way to safety stays at the top. The styles show one of the two.
  const safety = (
    <div className={styles.safety}>
      {hurts}
    </div>
  );
  const report = async (told: Pain) => {
    const saved = sendPain(owner, { ...told, exerciseId, source: "set" }, workout.id, () => void refresh());
    // Urgent advice does not wait for the connection.
    if (told.urgent) close();
    else {
      await saved;
      // The server takes out every move that loads the place. This one goes now, also without a connection.
      setHurting((all) => [...all, exerciseId]);
      dispatch({ type: "skip", exerciseId });
    }
    setAsking(null);
    setPain({ ...told, exerciseId });
  };

  const before = items[index - 1];
  const wasSkipped = before && progress.skipped.includes(before.exerciseId);
  const last = lastSet(items, progress);
  const undone = progress.firstSide !== null ? "the first side"
    : last && `set ${last.number}${last.move.exerciseId === exerciseId ? "" : ` of ${last.move.name}`}`;
  const takeBack = undone && (
    <Button tone="quiet" className={styles.small} busy={!isSettled} onClick={() => dispatch({ type: "undo" })}>Take back {undone}</Button>
  );

  let screen;
  if (restUntil !== null) {
    screen = (
      <Rest top={safety} key={restUntil} until={restUntil} next={`set ${count + 1} of ${move.sets}, ${amountOf(move)}`} onOver={() => dispatch({ type: "rested" })}>
        {takeBack}
        <div className={styles.bottom}>
          <div className={styles.main}><Button tone="plain" className={styles.go} busy={!isSettled} onClick={() => dispatch({ type: "rested" })}>Skip rest</Button></div>
          {always}
        </div>
      </Rest>
    );
  } else if (holdStart !== null && holdSeconds !== undefined) {
    screen = (
      <Hold top={safety} key={holdStart} name={move.name} seconds={holdSeconds} startedAt={holdStart} onOver={(seconds) => held(move, seconds)} actions={(seconds) => (
          <div className={styles.bottom}>
            <div className={styles.main}><Button tone="plain" className={styles.go} busy={!isSettled} onClick={() => held(move, seconds)}>Stop</Button></div>
            {always}
          </div>
      )} />
    );
  } else {
    screen = (
      <Move
        key={exerciseId}
        move={translated[exerciseId] ? { ...move, own: translated[exerciseId] } : move}
        focus={workout.focus}
        ownLanguage={workout.ownLanguage}
        onTranslate={async () => {
          const own = (await api.translateSteps(workout.id, exerciseId).catch(() => null))?.own;
          if (!own) return false;
          setEnglish(false);
          setTranslated((all) => ({ ...all, [exerciseId]: own }));
          return true;
        }}
        isEnglish={isEnglish}
        onEnglish={setEnglish}
        set={count + 1}
        weightKg={weightOf(progress, move)}
        onWeight={() => setAsking("weight")}
        isSettled={isSettled}
        isOtherSide={progress.firstSide !== null}
        onReps={(reps) => {
          unlockSound();   // for the tone at the end of the rest
          saveSet(move, { reps });
        }}
        onHold={startHold}
        header={
          <>
            {safety}
            <header className={styles.header}>
              <p><b>{workout.name ?? TYPE_NAMES[workout.type]}</b><span>Move {gone + index + 1} of {gone + items.length}</span></p>
              <Button tone="quiet" busy={!isSettled} onClick={finish}>Finish</Button>
            </header>
            {problem && <ErrorNote error={problem} onRetry={() => void refresh()} />}
            {!hasBegun(progress) && savedSets.length === 0 && (
              <Button tone="quiet" className={styles.small} busy={!isSettled} onClick={() => setAsking("type")}>Change type</Button>
            )}
            {wasSkipped && (
              <Button tone="quiet" className={styles.small} busy={!isSettled} onClick={() => dispatch({ type: "unskip", exerciseId: before.exerciseId })}>
                Back to {before.name}
              </Button>
            )}
            {takeBack}
          </>
        }
        footer={always}
      />
    );
  }

  return (
    <>
      {screen}
      <Sheet keepHistory open={asking === "type"} title="Change type" onClose={() => setAsking(null)}>
        {asking === "type" && (
          <ChangeType
            workout={workout}
            onStale={refresh}
            onChanged={(changed, isAsAsked) => {
              dispatch({ type: "restart" });
              accept(changed);
              if (isAsAsked) setAsking(null);
            }}
          />
        )}
      </Sheet>
      <Sheet keepHistory open={asking === "weight"} title="Your weight" onClose={() => setAsking(null)}>
        {asking === "weight" && (
          <ChooseWeight
            first={weightOf(progress, move)}
            onChoose={(weightKg) => {
              dispatch({ type: "weight", exerciseId, weightKg });
              setAsking(null);
            }}
          />
        )}
      </Sheet>
      <Sheet keepHistory open={asking === "pain"} title="Something hurts" onClose={() => setAsking(null)}>
        {asking === "pain" && <PainQuestions onReport={report} />}
      </Sheet>
    </>
  );
}

function Closed({ workout, isLater, isResting, isStopped }: { workout: WorkoutView; isLater: boolean; isResting: boolean; isStopped: boolean }) {
  const [title, text] = isLater ? ["Not yet", `This workout is ${workout.when}. You can start it on that day.`]
    : isResting ? ["Rest now", "You are resting, so this workout cannot start yet."]
    : isStopped ? ["Stopped for today", "Nothing was logged. Take care of yourself."]
      : workout.reason === "pain" ? ["Workout stopped", "You told us that something hurts, so rest today."]
        : workout.state === "done" ? ["Workout done", "This workout is already logged."]
          : ["Workout closed", "This workout was closed on another page."];
  return (
    <main className={styles.view}>
      <div className={styles.body}>
        <FocusHeading>{title}</FocusHeading>
        <p className={styles.cue}>{text}</p>
      </div>
      <div className={styles.bottom}><GoHome isMain /></div>
    </main>
  );
}
