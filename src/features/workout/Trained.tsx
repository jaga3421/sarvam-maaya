"use client";

import { Button } from "@/components/ui/Button";
import { FocusHeading } from "@/components/ui/FocusHeading";
import type { WorkoutView } from "@/contracts/calls";
import { GoHome } from "../live/actions";
import { currentMove, type DoneSet, type DoneSets } from "./progress";
import { readProgress } from "./storage";
import styles from "./workout.module.css";

const say = ({ reps, holdSeconds }: DoneSet): string => (holdSeconds === undefined ? `${reps}` : `${holdSeconds} s`);

/** What was done. The log (#21) takes this place: it is where the sets are saved. */
export function Trained({ workout, done, onBack }: { workout: WorkoutView; done: DoneSets; onBack: () => void }) {
  const moves = workout.items.filter(({ exerciseId }) => done[exerciseId]?.length);
  const canGoOn = currentMove(workout.items, readProgress(workout.id)) !== -1;
  return (
    <main className={styles.view}>
      <div className={styles.body}>
        <FocusHeading>{canGoOn ? "Finished for now" : "All moves done"}</FocusHeading>
        <ul className={styles.sets}>
          {moves.map(({ exerciseId, name }) => <li key={exerciseId}><span>{name}</span><b>{done[exerciseId].map(say).join(", ")}</b></li>)}
        </ul>
        <p>{moves.length > 0 ? "These sets are not logged yet. They stay in this tab." : "You did not do any sets."}</p>
      </div>
      <div className={styles.bottom}>
        {canGoOn && <Button tone="plain" onClick={onBack}>Back to the workout</Button>}
        <GoHome isMain />
      </div>
    </main>
  );
}
