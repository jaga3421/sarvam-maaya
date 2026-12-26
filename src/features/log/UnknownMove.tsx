"use client";

import { useId } from "react";
import { Button } from "@/components/ui/Button";
import type { DraftEntry, DraftSet } from "@/contracts/logs";
import { EXERCISES } from "@/domain/library/exercises";
import styles from "./log.module.css";
import type { MoveRow } from "./rows";

const say = ({ reps, holdSeconds, weightKg }: DraftSet): string =>
  [reps !== null && `${reps} reps`, holdSeconds !== null && `${holdSeconds} seconds`, weightKg !== null && `${weightKg} kg`].filter(Boolean).join(", ");

interface Props { entry: DraftEntry; rows: readonly MoveRow[]; isAsked: boolean; onChoose: (exerciseId: string) => void; onRemove: () => void }

/** A move that was heard, but that has no name we know. Its numbers go nowhere before the person says which one it was. */
export function UnknownMove({ entry: { said, sets }, rows, isAsked, onChoose, onRemove }: Props) {
  const id = useId();
  const today = rows.map(({ exerciseId, name }) => ({ id: exerciseId, name }));
  const others = EXERCISES.filter((move) => !today.some((one) => one.id === move.id));
  const options = (moves: { id: string; name: string }[]) => moves.map((move) => <option key={move.id} value={move.id}>{move.name}</option>);
  return (
    <section className={styles.move} aria-label={`Heard: ${said || "a move"}`}>
      <p><strong>You said “{said || "a move without a name"}”.</strong> {sets.map(say).filter(Boolean).join("; ")}</p>
      <label htmlFor={id}>Which move was it?</label>
      <select id={id} className={styles.which} value="" aria-invalid={isAsked || undefined} aria-describedby={isAsked ? `${id}-error` : undefined}
        onChange={(event) => onChoose(event.target.value)}>
        <option value="" disabled>Choose a move</option>
        <optgroup label="Today">{options(today)}</optgroup>
        <optgroup label="Other moves">{options(others)}</optgroup>
      </select>
      <div role="alert">{isAsked && <p id={`${id}-error`} className={styles.wrong}>Choose the move, or remove it.</p>}</div>
      <Button tone="quiet" onClick={onRemove}>Remove</Button>
    </section>
  );
}
