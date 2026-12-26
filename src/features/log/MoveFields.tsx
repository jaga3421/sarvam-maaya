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
  const change = (index: number, next: SetRow) => onChange({ ...row, sets: sets.map((set, i) => (i === index ? next : set)) });
  /** Typing answers every question about this set. */
  const edit = (index: number, { amount, weight }: SetRow, typed: Partial<SetRow>) => change(index, { amount, weight, isCounted: false, from: "typed", ...typed });
  const mark = (set: SetRow) => (set.from !== "heard" ? null : set.isUnsure ? (set.amount ? "Heard. Is this right?" : "Not clear. Type the number.") : "Heard");
  const box = (index: number, part: "amount" | "weight") => {
    const isWrong = wrong.some((one) => one.set === index && one.part === part);
    return (
      <input
        className={styles.box}
        aria-label={`${name}, set ${index + 1}, ${part === "amount" ? unit : "kg"}`}
        aria-invalid={isWrong || undefined}
        aria-describedby={[isWrong && `${id}-error`, mark(sets[index]!) && `${id}-heard-${index}`].filter(Boolean).join(" ") || undefined}
        inputMode={part === "weight" || isHold ? "decimal" : "numeric"}
        autoComplete="off"
        value={sets[index]![part]}
        onChange={(event) => edit(index, sets[index]!, { [part]: event.target.value })}
      />
    );
  };
  const isBlank = (set: SetRow) => !set.isCounted && set.amount.trim() === "";

  return (
    <fieldset className={styles.move}>
      <legend>{name}</legend>
      {planned !== null && sets.some(isBlank) && (
        <Button tone="quiet" onClick={() => onChange({ ...row, sets: sets.map((set) => (isBlank(set) ? { amount: String(planned), weight: set.weight, isCounted: false, from: "plan" } : set)) })}>
          As planned: {planned} {unit}
        </Button>
      )}
      <ul>
        {sets.map((set, i) => (
          <li key={i}>
            <span>Set {i + 1}</span>
            {set.isCounted ? <b>{set.amount} {unit}, counted</b> : <span>{box(i, "amount")} {unit}{eachSide && " each side"}</span>}
            {hasWeight && !set.isCounted && <span>{box(i, "weight")} kg</span>}
            {mark(set) && <small id={`${id}-heard-${i}`} className={set.isUnsure ? styles.unsure : styles.heard}>{mark(set)}</small>}
            {set.said && <Choice set={set} unit={unit} name={`${name}, set ${i + 1}`} onChoose={(next) => change(i, next)} />}
          </li>
        ))}
      </ul>
      <div role="alert">{wrong[0] && <p id={`${id}-error`} className={styles.wrong}>{wrong[0].message}</p>}</div>
      {sets.length < MOST_SETS && (
        <Button tone="quiet" aria-label={`Add a set of ${name}`} onClick={() => onChange({ ...row, sets: [...sets, { amount: "", weight: sets.at(-1)?.weight ?? "", isCounted: false, from: "plan" }] })}>
          Add a set
        </Button>
      )}
    </fieldset>
  );
}

/** Two different numbers for one set. The first one stays until somebody chooses the other. */
function Choice({ set: { said, ...kept }, unit, name, onChoose }: { set: SetRow; unit: string; name: string; onChoose: (set: SetRow) => void }) {
  if (!said) return null;
  const say = ({ amount, weight }: { amount: string; weight: string }) => `${amount} ${unit}${weight !== kept.weight || said.weight !== kept.weight ? `, ${weight || 0} kg` : ""}`;
  // The person decided, so a reading that comes later asks nothing about it.
  const from = kept.from === "heard" ? "typed" : kept.from;
  return (
    <div role="group" aria-label={name} className={styles.choice}>
      {kept.amount === "" ? <p>You may have said {say(said)}.</p>
        : kept.from === "heard" ? <p>We heard {say(kept)}, and also {say(said)}. Which is right?</p>
          : <p>{kept.isCounted ? "Counted" : "Entered"}: {say(kept)}. You said: {say(said)}.</p>}
      <Button tone="plain" onClick={() => onChoose({ ...kept, from, isUnsure: false })}>{kept.amount === "" ? "No" : `Keep ${say(kept)}`}</Button>
      <Button tone="plain" onClick={() => onChoose({ ...said, isCounted: false, from: "typed" })}>Use {say(said)}</Button>
    </div>
  );
}
