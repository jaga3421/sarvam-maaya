"use client";

import { type FormEvent, useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ChipGroup } from "@/components/ui/ChipGroup";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FieldFrame } from "@/components/ui/Field";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { Sheet } from "@/components/ui/Sheet";
import { useSettled } from "@/components/ui/useSettled";
import type { WorkoutView } from "@/contracts/calls";
import type { LogSaved } from "@/contracts/workouts";
import { painWords } from "@/domain/pain-words";
import type { BodyArea, Felt } from "@/domain/types";
import { unlockSound } from "@/live/sound";
import { api, ApiError } from "../api";
import { type Problem, problemOf } from "../home/useHome";
import { GoHome } from "../live/actions";
import { PainAdvice } from "../pain/PainAdvice";
import { type Pain, PainQuestions } from "../pain/PainQuestions";
import { sendPain, soon } from "../pain/send";
import { advance, canUndo, currentMove, type DoneSets, lastSkipped, type ProgressEvent } from "../workout/progress";
import { clearProgress, readProgress, writeProgress } from "../workout/storage";
import styles from "./log.module.css";
import { MoveFields } from "./MoveFields";
import { FEELINGS, isSameLog, type MoveRow, readRows, rowsOf, type Wrong } from "./rows";

const MOST_NOTE = 500;

/** `isOther`: the server had a log already, and it is not the one on the screen. */
export interface Logged { rows: MoveRow[]; saved: LogSaved; isOther: boolean }

interface Props {
  /** The mark of the signed-in person, for what must still reach the server later. */
  owner: string;
  workout: WorkoutView;
  /** The sets of the workout that has just ended here. Null when the log was opened by itself. */
  done: DoneSets | null;
  /** Back to the moves. */
  onBack: () => void;
  onSaved: (logged: Logged) => void;
}

/** Everything that was done, to check and complete. Nothing is saved before "Confirm and save". */
export function Log({ owner, workout, done, onBack, onSaved }: Props) {
  // Also what a camera or the test page has saved meanwhile.
  const [progress] = useState(() => {
    const kept = readProgress(workout.id);
    return advance({ ...kept, done: done ?? kept.done }, { type: "synced", workout });
  });
  const [rows, setRows] = useState(() => rowsOf(workout, progress.done));
  const [note, setNote] = useState("");
  const [felt, setFelt] = useState<Felt | null>(null);
  const [wrong, setWrong] = useState<Wrong[]>([]);
  const [isEmpty, setEmpty] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** `saves`: the answer goes on with Confirm. */
  const [asking, setAsking] = useState<{ guess: BodyArea | null; saves: boolean } | null>(null);
  const [isReporting, setReporting] = useState(false);
  /** `saves`: the question came with Confirm. */
  const [pain, setPain] = useState<(Pain & { saves: boolean }) | null>(null);
  const [ending, setEnding] = useState<"urgent" | "skipped" | null>(null);
  const [wantsForm, setWantsForm] = useState(done === null || Object.values(progress.done).some((sets) => sets.length > 0));
  /** The words about pain that were answered already. Changing the note asks again. */
  const answered = useRef<string | null>(null);
  const [saved, setSaved] = useState<LogSaved | null>(null);
  /** Counts up when the person must be led to what stopped the log. */
  const [stops, setStops] = useState(0);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (stops === 0) return;
    const box = form.current?.querySelector<HTMLElement>("[aria-invalid]");
    const target = box ?? form.current?.querySelector<HTMLElement>("[type=submit]");
    target?.focus({ preventScroll: true });
    // The message of a box is below the sets of its move, and the other ones are above the button.
    document.getElementById(box?.getAttribute("aria-describedby") ?? "")?.scrollIntoView({ block: "center" });
    target?.scrollIntoView({ block: box ? "nearest" : "center" });
  }, [stops]);

  // The log can be saved behind the advice, and also after it was closed.
  const goOn = useEffectEvent((kept: LogSaved) => {
    const typed = { entries: readRows(rows).entries, note: note.trim(), ...(felt && { felt }) };
    onSaved({ rows, saved: kept, isOther: !isSameLog(typed, kept.log) });
  });
  const isAway = asking !== null || pain !== null;
  useEffect(() => {
    if (saved && !isAway) goOn(saved);
  }, [saved, isAway]);

  const canSkip = workout.state === "planned" || workout.state === "confirmed";
  const canGoOn = done !== null && currentMove(workout.items, progress) !== -1;
  // The last tap in the workout can have been a wrong one, and it led here.
  const skipped = done !== null && !canGoOn ? lastSkipped(workout.items, progress) : undefined;
  const last = done !== null && !canGoOn ? workout.items.at(-1) : undefined;
  const goBack = (event: ProgressEvent) => {
    writeProgress(workout.id, advance(progress, event));
    onBack();
  };
  const waysBack = (tone: "main" | "quiet") => (
    <>
      {canGoOn && <Button tone={tone} disabled={isBusy} onClick={onBack}>Back to the workout</Button>}
      {skipped && (
        <Button tone={tone} disabled={isBusy} onClick={() => goBack({ type: "unskip", exerciseId: skipped.exerciseId })}>Back to {skipped.name}</Button>
      )}
      {last && last !== skipped && canUndo(progress, last.exerciseId) && (
        <Button tone={tone} disabled={isBusy} onClick={() => goBack({ type: "undo", exerciseId: last.exerciseId })}>Take back the last set</Button>
      )}
    </>
  );
  // What takes the place of "Set 2 done" here must not get its second tap.
  const page = `${styles.log} ${useSettled("log") ? "" : styles.settling}`;

  /** Saves the log, once. After a failure everything stays as it is, and a second try cannot log twice. */
  const save = async () => {
    const { entries } = readRows(rows);
    setBusy(true);
    setProblem(null);
    try {
      const kept = await api.sendLog(workout.id, {
        entries, ...(note.trim() && { note: note.trim() }), ...(felt && { felt }), source: "typed",
      });
      clearProgress(workout.id);
      setSaved(kept);
    } catch (error) {
      setProblem(problemOf(error));
      if (error instanceof ApiError && error.code === "WORKOUT_CLOSED") clearProgress(workout.id);
    }
    setBusy(false);
  };

  const confirm = (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    unlockSound();   // so that the second call can be heard
    const read = readRows(rows);
    setWrong(read.wrong);
    setEmpty(read.wrong.length === 0 && read.entries.length === 0);
    const hint = answered.current === note ? null : painWords(note);
    // Before anything else: whoever writes about their chest is asked even when a number is missing.
    if (hint) return setAsking({ guess: hint.area, saves: true });
    if (read.wrong.length > 0) setStops((count) => count + 1);
    else if (read.entries.length > 0) void save();
  };

  const report = async (told: Pain) => {
    answered.current = note;
    setReporting(true);
    const saves = asking?.saves ?? false;
    if (told.urgent) {
      // Nothing waits for this, and nothing else is saved.
      void sendPain(owner, { ...told, source: "log" });
      clearProgress(workout.id);
    } else {
      const read = readRows(rows);
      // The log goes first, because the report can take the moves out of a workout that was only planned, or close it.
      const both = async () => {
        if (saves && read.wrong.length === 0 && read.entries.length > 0) await save();
        await sendPain(owner, { ...told, source: "log" });
      };
      await soon(both());
    }
    setReporting(false);
    setAsking(null);
    setPain({ ...told, saves });
  };
  const nothingHurts = () => {
    answered.current = note;
    setAsking(null);
    const read = readRows(rows);
    if (read.wrong.length === 0 && read.entries.length > 0) void save();
    else setStops((count) => count + 1);
  };

  const skip = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await api.decide(workout.id, { action: "skip" });
      clearProgress(workout.id);
      setEnding("skipped");
    } catch (error) {
      setProblem(problemOf(error));
    }
    setBusy(false);
  };

  if (pain) {
    return (
      <PainAdvice
        pain={pain}
        onStop={null}
        onClose={() => {
          setPain(null);
          if (pain.urgent) setEnding("urgent");
          else if (pain.saves) setStops((count) => count + 1);
        }}
      />
    );
  }
  if (ending) {
    return (
      <main className={styles.log}>
        <FocusHeading>{ending === "urgent" ? "Rest now" : "No workout today"}</FocusHeading>
        <p>{ending === "urgent" ? "Your workout was not logged, and that is fine. Your health comes first." : "That is fine. See you at the next one."}</p>
        <GoHome isMain />
      </main>
    );
  }
  const skipButton = canSkip && (
    <Button tone="quiet" disabled={isBusy} onClick={() => void skip()}>Skip this workout</Button>
  );
  if (!wantsForm) {
    return (
      <main className={page}>
        <FocusHeading>No sets yet</FocusHeading>
        <p>There is nothing to log so far.</p>
        {problem && <ErrorNote error={problem} />}
        {waysBack("main")}
        <Button tone="plain" onClick={() => setWantsForm(true)}>I did train</Button>
        {skipButton}
        <GoHome />
      </main>
    );
  }

  const change = (index: number, row: MoveRow) => {
    setRows((all) => all.map((old, i) => (i === index ? row : old)));
    setWrong((all) => all.filter(({ move }) => move !== index));
    setEmpty(false);
  };
  return (
    <main className={page}>
      <form ref={form} onSubmit={confirm} noValidate>
        <FocusHeading>How did it go?</FocusHeading>
        <p>Check your numbers. Leave a set empty if you did not do it.</p>
        {rows.map((row, i) => (
          <MoveFields key={row.exerciseId} row={row} wrong={wrong.filter(({ move }) => move === i)} onChange={(next) => change(i, next)} />
        ))}
        <ChipGroup label="How did it feel? (optional)" options={FEELINGS} value={felt} onChange={setFelt} />
        <FieldFrame label="Note (optional)">
          {(ids) => <textarea {...ids} className={styles.note} rows={3} maxLength={MOST_NOTE} value={note} onChange={(event) => setNote(event.target.value)} />}
        </FieldFrame>
        <div role="alert">{isEmpty && <p className={styles.empty}>Enter at least one set to save your workout.</p>}</div>
        {problem && <ErrorNote error={problem} />}
        <Button type="submit" busy={isBusy} busyText="Saving…">Confirm and save</Button>
        <div className={styles.more}>
          {waysBack("quiet")}
          <Button tone="quiet" disabled={isBusy} onClick={() => setAsking({ guess: null, saves: false })}>Something hurts</Button>
          {isEmpty && skipButton}
        </div>
        <GoHome />
      </form>
      <Sheet keepHistory open={asking !== null} title={asking?.saves ? "Did something hurt?" : "Something hurts"} onClose={() => setAsking(null)}>
        {asking && (
          <>
            {asking.saves && <p>Your note sounds like it.</p>}
            <PainQuestions guess={asking.guess} onReport={report} />
            {asking.saves && <Button tone="quiet" disabled={isReporting} onClick={nothingHurts}>No, nothing hurts</Button>}
          </>
        )}
      </Sheet>
    </main>
  );
}
