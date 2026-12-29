"use client";

import { type ReactNode, type Ref, useImperativeHandle, useState } from "react";
import { Button } from "@/components/ui/Button";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { Stepper, type StepperValue } from "@/components/ui/Stepper";
import type { MoveView, WorkoutView } from "@/contracts/calls";
import { FIRST_WEIGHT } from "./ChooseWeight";
import styles from "./workout.module.css";

const MOST_REPS = 200;

interface Props {
  move: MoveView;
  focus: WorkoutView["focus"];
  /** The language of the person, when there are translations in it. */
  ownLanguage: WorkoutView["ownLanguage"];
  /** Asks for the steps in that language, when they are not prepared. */
  onTranslate: () => Promise<boolean>;
  isEnglish: boolean;
  onEnglish: (isEnglish: boolean) => void;
  /** From 1. */
  set: number;
  /** The weight for this set, or null when nobody has told one. */
  weightKg: number | null;
  onWeight: () => void;
  /** False for a moment after the view changed, when a second tap must do nothing. */
  isSettled: boolean;
  /** The first side is done, and the other one is next. */
  isOtherSide: boolean;
  /** "Form check is off" is said once for each workout. */
  tellsOff: boolean;
  header: ReactNode;
  /** Before the name of the move, for somebody who wants it. */
  handsFreeFirst: ReactNode;
  handsFree: ReactNode;
  footer: ReactNode;
  /** Presses "Set done" for somebody who said it. False when the number of reps is wrong. */
  doneRef: Ref<() => boolean>;
  onReps: (reps: number) => void;
  onHold: () => void;
}

/** A tap translates the steps of this move. Without a good translation the English ones stay. */
function Translate({ name, onTranslate }: { name: string; onTranslate: () => Promise<boolean> }) {
  const [state, setState] = useState<"ready" | "busy" | "failed">("ready");
  return (
    <div className={styles.language}>
      <p role="status">{state === "failed" && `No good translation into ${name} now. Please follow the English steps.`}</p>
      <Button
        tone="quiet"
        busy={state === "busy"}
        busyText="Translating…"
        onClick={async () => {
          setState("busy");
          if (!(await onTranslate())) setState("failed");
        }}
      >
        Show in {name}
      </Button>
    </div>
  );
}

/** One move: what to do, how, and the button for the set that is on. */
export function Move({ move, focus, ownLanguage, onTranslate, isEnglish, onEnglish, set, weightKg, onWeight, isSettled, isOtherSide, tellsOff, header, handsFreeFirst, handsFree, footer, doneRef, onReps, onHold }: Props) {
  const { name, sets, reps, holdSeconds, eachSide, hasWeight = move.weightKg !== undefined, formCheck } = move;
  const own = ownLanguage && move.own;
  const { steps, cue } = own && !isEnglish ? own : move;
  const lang = own && !isEnglish ? ownLanguage.code : undefined;
  const mistake = focus?.exerciseId === move.exerciseId ? focus : null;
  const said = lang && mistake?.own ? mistake.own : mistake;
  const isHold = holdSeconds !== undefined;
  // Above the steps only as long as it is needed for the first set.
  const weightButton = (
    <div className={styles.weight}>
      {weightKg === null && <p>{FIRST_WEIGHT}</p>}
      <Button tone="quiet" onClick={onWeight}>{weightKg === null ? "Set your weight" : "Change the weight"}</Button>
    </div>
  );
  return (
    <main className={styles.view}>
      {header}
      <div className={styles.body}>
        {handsFreeFirst}
        <FocusHeading>{name}</FocusHeading>
        <p className={styles.target}>
          <b>{isHold ? holdSeconds : reps}</b>
          <span>
            {isHold ? "seconds" : "reps"}{eachSide && " each side"}
            <small>Set {set} of {sets}{weightKg !== null && ` · ${weightKg} kg`}</small>
          </span>
        </p>
        {hasWeight && weightKg === null && weightButton}
        <ol className={styles.steps} lang={lang}>
          {steps.map((step) => <li key={step}>{step}</li>)}
        </ol>
        <p className={styles.cue} lang={lang}>{cue}</p>
        {hasWeight && weightKg !== null && weightButton}
        {said && (
          <section className={styles.focus} aria-label="Last time">
            <p>Last time</p>
            <p lang={said === mistake ? undefined : lang}>{said.point}. <strong>{said.cue}.</strong></p>
          </section>
        )}
        {own && (
          <div className={styles.language}>
            {lang && !ownLanguage.isChecked && <p>Translated by a computer. No speaker has checked it yet.</p>}
            <Button tone="quiet" onClick={() => onEnglish(!isEnglish)}>Show in {isEnglish ? ownLanguage.name : "English"}</Button>
          </div>
        )}
        {ownLanguage?.isLive && !own && <Translate name={ownLanguage.name} onTranslate={onTranslate} />}
        <FormCheck state={formCheck} tellsOff={tellsOff} />
        {handsFree}
      </div>
      <div className={styles.bottom}>
        {isHold ? (
          <div className={styles.main}><Button className={styles.go} busy={!isSettled} onClick={onHold}>{isOtherSide ? "Other side" : "Start hold"}</Button></div>
        ) : (
          <Reps key={`${move.exerciseId}${set}`} set={set} target={reps ?? 0} eachSide={eachSide} isSettled={isSettled} doneRef={doneRef} onDone={onReps} />
        )}
        {footer}
      </div>
    </main>
  );
}

interface RepsProps { set: number; target: number; eachSide: boolean; isSettled: boolean; doneRef: Props["doneRef"]; onDone: (reps: number) => void }

function Reps({ set, target, eachSide, isSettled, doneRef, onDone }: RepsProps) {
  const [reps, setReps] = useState<StepperValue>(target);
  const [isWrong, setWrong] = useState(false);
  const done = () => {
    const isFine = typeof reps === "number" && Number.isInteger(reps) && reps >= 0 && reps <= MOST_REPS;
    setWrong(!isFine);
    if (isFine) onDone(reps);
    return isFine;
  };
  useImperativeHandle(doneRef, () => done);
  return (
    <>
      <div className={styles.reps}>
        <Stepper label={eachSide ? "Reps done on each side" : "Reps done"} value={reps} min={0} max={MOST_REPS} onChange={setReps}
          error={isWrong ? `Enter a whole number from 0 to ${MOST_REPS}.` : null} />
      </div>
      <div className={styles.main}><Button className={styles.go} busy={!isSettled} onClick={done}>Set {set} done</Button></div>
    </>
  );
}

function FormCheck({ state, tellsOff }: { state: MoveView["formCheck"]; tellsOff: boolean }) {
  const [isOn, setOn] = useState(false);
  switch (state) {
    // Not sent by the server before the camera exists.
    case "available":
      return (
        <label className={styles.check}>
          <input type="checkbox" role="switch" checked={isOn} onChange={(event) => setOn(event.target.checked)} />
          Check my form with the camera
        </label>
      );
    case "not_yet":
      return <p className={styles.soft}>Form check with the camera is coming soon.</p>;
    case "off":
      return tellsOff ? <p className={styles.soft}>Form check is built for beginners, so it is off for you. Your calls and logging still work.</p> : null;
  }
}
