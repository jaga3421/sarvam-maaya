"use client";

import { useId } from "react";
import { Button } from "@/components/ui/Button";
import styles from "./log.module.css";
import { MOST_SETS, type MoveRow, type SetRow, type Wrong } from "./rows";

/** One move with a line for each set. */
export function MoveFields({ row, wrong, onChange }: { row: MoveRow; wrong: Wrong[]; onChange: (row: MoveRow) => void }) {
  const id = useId();
  const { name, isHold, eachSide, hasWeight, planned, sets } = row;
  const unit = isHold ? "seconds" : "reps";
  const edit = (index: number, change: Partial<SetRow>) => onChange({ ...row, sets: sets.map((set, i) => (i === index ? { ...set, ...change } : set)) });
  const box = (index: number, part: "amount" | "weight") => {
    const isWrong = wrong.some((one) => one.set === index && one.part === part);
    return (
      <input
        className={styles.box}
        aria-label={`${name}, set ${index + 1}, ${part === "amount" ? unit : "kg"}`}
        aria-invalid={isWrong || undefined}
        aria-describedby={isWrong ? `${id}-error` : undefined}
        inputMode={part === "weight" || isHold ? "decimal" : "numeric"}
        autoComplete="off"
        value={sets[index]![part]}
        onChange={(event) => edit(index, { [part]: event.target.value })}
      />
    );
  };
  const isBlank = (set: SetRow) => !set.isCounted && set.amount.trim() === "";

  return (
    <fieldset className={styles.move}>
      <legend>{name}</legend>
      {planned !== null && sets.some(isBlank) && (
        <Button tone="quiet" onClick={() => onChange({ ...row, sets: sets.map((set) => (isBlank(set) ? { ...set, amount: String(planned) } : set)) })}>
          As planned: {planned} {unit}
        </Button>
      )}
      <ul>
        {sets.map((set, i) => (
          <li key={i}>
            <span>Set {i + 1}</span>
            {set.isCounted ? <b>{set.amount} {unit}, counted</b> : <span>{box(i, "amount")} {unit}{eachSide && " each side"}</span>}
            {hasWeight && !set.isCounted && <span>{box(i, "weight")} kg</span>}
          </li>
        ))}
      </ul>
      <div role="alert">{wrong[0] && <p id={`${id}-error`} className={styles.wrong}>{wrong[0].message}</p>}</div>
      {sets.length < MOST_SETS && (
        <Button tone="quiet" aria-label={`Add a set of ${name}`} onClick={() => onChange({ ...row, sets: [...sets, { amount: "", weight: sets.at(-1)?.weight ?? "", isCounted: false }] })}>
          Add a set
        </Button>
      )}
    </fieldset>
  );
}
