"use client";

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ChipGroup } from "@/components/ui/ChipGroup";
import { ErrorNote } from "@/components/ui/ErrorNote";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { DraftEntry } from "@/contracts/logs";
import type { OpenLog, Proposal } from "@/contracts/talk";
import type { LogSaved } from "@/contracts/workouts";
import type { Felt } from "@/domain/types";
import { unlockSound } from "@/live/sound";
import { type Problem, problemOf } from "../home/useHome";
import { FEELINGS, hearSets, isSameLog, readRows, type Wrong } from "../log/rows";
import { UnknownMove } from "../log/UnknownMove";
import { useApi } from "../useApi";
import { advance } from "../workout/progress";
import { clearProgress, readProgress } from "../workout/storage";
import styles from "./cards.module.css";
import { HandSheet } from "./HandSheet";
import { cardRows, CLOSED, hasMissing, openLog, sayRow } from "./log-card";
import type { ProposalNews } from "./ProposalCard";

const NOTES = {
  unknown: "One move is not clear. Choose it above, or remove it.",
  missing: "A number is missing. Say it, or change it by hand.",
  empty: "There are no sets yet. Say them, or change them by hand.",
};

/** Her words after a save, with the numbers of the new home. */
function saySaved({ streak: { current }, callsConsent }: HomeView, { postCallId }: LogSaved, isOther: boolean): string {
  if (isOther) return "This workout was saved already, with other numbers. They stay as they were.";
  const saved = current > 1 ? `Saved. That is ${current} workouts in a row.` : "Saved. Well done.";
  if (postCallId) return `${saved} I will call you in a few seconds.`;
  return callsConsent ? saved : `${saved} Shall we talk about it?`;
}

interface Props {
  className: string; proposal: Proposal & { kind: "log" }; workout: WorkoutView;
  onDone: (news: ProposalNews) => void; onGone: () => void; onStale: () => void; onChange: (log: OpenLog, unknown: DraftEntry[]) => void;
}

/** The sets as they were heard, to check. Only "Save my workout" saves them. */
export function LogCard({ className, proposal, workout, onDone, onGone, onStale, onChange }: Props) {
  const api = useApi();
  const id = useId();
  const [done] = useState(() => advance(readProgress(workout.id), { type: "synced", workout }).done);
  const [{ rows, unknown }, setCard] = useState(() => cardRows(workout, done, proposal.entries));
  const [felt, setFelt] = useState<Felt | null>(proposal.felt);
  const [wrong, setWrong] = useState<Wrong[]>([]);
  const [note, setNote] = useState<keyof typeof NOTES | null>(null);
  const [isByHand, setByHand] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const isSending = useRef(false);

  const tell = useEffectEvent(() => onChange(openLog(workout.id, rows, felt, done), unknown));
  useEffect(() => tell(), [rows, unknown, felt]);

  const save = async () => {
    if (isSending.current) return;
    unlockSound();   // so that the second call can be heard
    const read = readRows(rows);
    setWrong(read.wrong);
    if (read.wrong.length > 0) return setByHand(true);
    const stop = unknown.length > 0 ? "unknown" : hasMissing(rows) ? "missing" : read.entries.length === 0 ? "empty" : null;
    setNote(stop);
    if (stop) return;
    isSending.current = true;
    setBusy(true);
    setProblem(null);
    const sent = { entries: read.entries, ...(felt && { felt }) };
    try {
      const saved = await api.sendLog(workout.id, { ...sent, source: proposal.entries.length > 0 ? "voice" : "typed" });
      clearProgress(workout.id);
      onDone({ kind: "logged", home: saved.home, text: saySaved(saved.home, saved, !isSameLog(sent, saved.log)) });
    } catch (error) {
      const trouble = problemOf(error);
      if (trouble.code === "WORKOUT_CLOSED") onStale();
      setProblem(trouble.code === "WORKOUT_CLOSED" ? { message: CLOSED, retryable: false, code: trouble.code } : trouble);
    }
    isSending.current = false;
    setBusy(false);
  };

  const shown = rows.flatMap((row) => {
    const said = sayRow(row);
    return said ? [{ id: row.exerciseId, name: row.name, ...said }] : [];
  });
  const isClosed = problem?.code === "WORKOUT_CLOSED";
  return (
    <section className={className} aria-labelledby={id}>
      <h2 id={id}>Your sets</h2>
      {shown.length > 0 ? (
        <ul className={styles.sets}>
          {shown.map(({ id: move, name, amounts, isUnsure }) => (
            <li key={move}>
              <span>{name}</span><b>{amounts}</b>
              {isUnsure && <small className={styles.check}>Please check</small>}
            </li>
          ))}
        </ul>
      ) : <p>No sets yet.</p>}
      {unknown.map((entry, i) => (
        <div key={`${entry.said}${i}`} className={styles.unknown}>
          <small className={styles.check}>Please check</small>
          <UnknownMove
            entry={entry} rows={rows} isAsked={note === "unknown"}
            onChoose={(exerciseId) => {
              setCard((card) => ({ rows: hearSets(card.rows, { ...entry, exerciseId, check: false }), unknown: card.unknown.filter((one) => one !== entry) }));
              setNote(null);
            }}
            onRemove={() => {
              setCard((card) => ({ ...card, unknown: card.unknown.filter((one) => one !== entry) }));
              setNote(null);
            }}
          />
        </div>
      ))}
      <ChipGroup label="How was it?" options={FEELINGS} value={felt} onChange={setFelt} />
      <div role="alert">{note && <p className={styles.stop}>{NOTES[note]}</p>}</div>
      {problem && <ErrorNote error={problem} onRetry={() => void save()} />}
      {isClosed ? <Button onClick={onGone}>Okay</Button> : (
        <>
          <Button busy={isBusy} busyText="Saving…" onClick={() => void save()}>Save my workout</Button>
          <Button tone="plain" disabled={isBusy} onClick={() => setByHand(true)}>Change by hand</Button>
          <p className={styles.hint}>You can also say: no, the last one was 7.</p>
        </>
      )}
      <HandSheet
        open={isByHand} rows={rows} wrong={wrong}
        onChange={(index, row) => {
          setCard((card) => ({ ...card, rows: card.rows.map((old, i) => (i === index ? row : old)) }));
          setWrong((all) => all.filter(({ move }) => move !== index));
          setNote(null);
        }}
        onClose={() => setByHand(false)}
        onDone={() => {
          const read = readRows(rows);
          setWrong(read.wrong);
          if (read.wrong.length === 0) setByHand(false);
        }}
      />
    </section>
  );
}
