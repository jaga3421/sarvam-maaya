"use client";

import { type FormEvent, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { showFirstWrong } from "@/components/ui/show-wrong";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FocusHeading } from "@/components/ui/FocusHeading";
import type { HomeView } from "@/contracts/calls";
import type { PlanDraft } from "@/contracts/documents";
import { draftNotes } from "@/domain/documents";
import type { Profile } from "@/domain/types";
import { type Problem, problemOf } from "../home/useHome";
import { choicesFor, type Day, daysOf, type Part, readDays, type Row, type State, statesOf, withMove, withTyped, type Wrong } from "./rows";
import styles from "./own-plan.module.css";
import { useApi } from "../useApi";

interface Props {
  draft: PlanDraft;
  profile: Profile;
  /** They have a plan of their own already, and this one would take its place. */
  isOwn: boolean;
  onSaved: (home: HomeView) => void;
  /** Without saving, also for Back. */
  onClose: () => void;
}

/** What was read from the page, to check and to change. Nothing is saved before "Use this plan". */
export function PlanReview({ draft, profile, isOwn, onSaved, onClose }: Props) {
  const api = useApi();
  const [days, setDays] = useState(() => daysOf(draft, profile));
  const [wrong, setWrong] = useState<Wrong[]>([]);
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const saved = useRef<HomeView | null>(null);
  const id = useId();

  // One history entry for this view, so that Back returns to the page it came from. Every way out goes through it.
  const onBack = useEffectEvent(() => {
    if (window.history.state?.review === id) return;   // a sheet over it was closed
    if (saved.current) return onSaved(saved.current);
    if (!isBusy) return onClose();
    window.history.pushState({ ...window.history.state, review: id }, "");
  });
  useEffect(() => {
    if (window.history.state?.review !== id) window.history.pushState({ ...window.history.state, review: id }, "");
    const back = () => onBack();
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [id]);

  const change = (day: number, row: number, next: Row) => {
    setDays((all) => all.map((one, d) => (d === day ? { ...one, rows: one.rows.map((old, r) => (r === row ? next : old)) } : one)));
    setWrong((all) => all.filter((one) => one.day !== day || one.row !== row));
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    const { plan, wrong: found } = readDays(days, profile);
    if (found.length > 0) {
      flushSync(() => setWrong(found));
      showFirstWrong(form.current);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      saved.current = (await api.savePlan(plan)).home;
      window.history.back();
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  };

  const states = days.map((day) => statesOf(day, profile));
  const canUse = states.flat().some(({ is }) => is === "in" || is === "asked");
  const notes = draftNotes(draft);
  return (
    <form ref={form} className={styles.review} method="post" onSubmit={(event) => void save(event)} noValidate>
      <FocusHeading>Check your plan</FocusHeading>
      <p>This plan is from your paper. Maaya has not checked if it is right for you.</p>
      {notes.length > 0 && <Banner tone="warn">{notes.map((note) => <p key={note}>{note}</p>)}</Banner>}
      {days.length > 1 && <p>Your training days take these in turn.</p>}
      {days.map((day, d) => (
        <DayCard key={d} day={day} states={states[d]!} profile={profile} wrong={wrong.filter((one) => one.day === d)} onChange={(row, next) => change(d, row, next)} />
      ))}
      {!canUse && <p role="status">There is no move left that is right for you now, so this plan cannot be used.</p>}
      {problem && <ErrorNote error={problem} />}
      <div className={styles.answers}>
        {canUse && <Button type="submit" busy={isBusy} busyText="Saving…">Use this plan</Button>}
        <Button tone="plain" disabled={isBusy} onClick={() => window.history.back()}>{isOwn ? "Keep the plan I have" : "Keep Maaya’s plan"}</Button>
      </div>
    </form>
  );
}

interface DayProps { day: Day; states: State[]; profile: Profile; wrong: Wrong[]; onChange: (row: number, next: Row) => void }

function DayCard({ day, states, profile, wrong, onChange }: DayProps) {
  const id = useId();
  return (
    <section className={styles.day} aria-labelledby={id}>
      <h2 id={id}>{day.label}</h2>
      <ul>
        {day.rows.map((row, r) => (
          <MoveRow key={r} row={row} state={states[r]!} choices={choicesFor(day, row, profile).map(({ id: value, name }) => ({ value, name }))}
            wrong={wrong.filter((one) => one.row === r)} onChoose={(move) => onChange(r, withMove(row, move, profile))} onChange={(next) => onChange(r, next)} />
        ))}
      </ul>
      {!states.some(({ is }) => is === "in" || is === "asked") && <p role="status">No move is left on this day, so we leave the day out.</p>}
    </section>
  );
}

interface RowProps {
  row: Row; state: State; choices: { value: string; name: string }[]; wrong: Wrong[];
  onChoose: (exerciseId: string) => void; onChange: (row: Row) => void;
}

function MoveRow({ row, state, choices, wrong, onChoose, onChange }: RowProps) {
  const id = useId();
  const { read, move, suggested, isUnsure } = row;
  const name = move?.name ?? `“${read.said}”`;
  if (state.is === "out" || state.is === "blocked") {
    return (
      <li>
        <p><s>{name}</s></p>
        {state.is === "blocked" ? <p className={styles.soft}>{state.why}</p>
          : <Button tone="quiet" aria-label={`Put back: ${name}`} onClick={() => onChange({ ...row, isOut: false })}>Put back</Button>}
      </li>
    );
  }

  const isHold = move?.measure === "hold";
  const unit = isHold ? "seconds" : "reps";
  const errorOf = (part: Wrong["part"]) => (wrong.some((one) => one.part === part) ? `${id}-error` : false);
  const describe = (part: Wrong["part"], ...more: (string | false)[]) => ({
    "aria-invalid": errorOf(part) ? true : undefined, "aria-describedby": [errorOf(part), ...more].filter(Boolean).join(" ") || undefined,
  });
  const box = (part: Part, label: string) => (
    <span className={styles.number}>
      <input className={styles.box} aria-label={`${name}, ${label}`} inputMode={part === "weight" ? "decimal" : "numeric"} autoComplete="off" value={row[part]}
        {...describe(part, suggested.includes(part) && `${id}-ours`, isUnsure && `${id}-unsure`)}
        onChange={(event) => onChange(withTyped(row, part, event.target.value))} />
      {label}
    </span>
  );
  const ours = suggested.map((part) => (part === "sets" ? "sets" : unit)).join(" and ");
  return (
    <li>
      {move && <h3>{name}</h3>}
      {/* The name on the page stays in sight where ours could be the wrong one. */}
      {!move ? <p>We do not know {name}. Choose the closest move, or leave it out.</p>
        : isUnsure && <p id={`${id}-unsure`} className={styles.unsure}>Is this right? Your page says “{read.said}”.</p>}
      {(!move || isUnsure) && (
        <select className={styles.which} aria-label={`Move for “${read.said}”`} value={move?.id ?? ""} {...describe("move")} onChange={(event) => onChoose(event.target.value)}>
          {!move && <option value="" disabled>Choose a move</option>}
          {choices.map(({ value, name: label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      )}
      {move && (
        <div className={styles.numbers}>
          {box("sets", "sets")}
          {box("amount", unit)}
          {move.eachSide && <span>each side</span>}
          {move.type === "resistance" && box("weight", "kg")}
        </div>
      )}
      {ours && <p id={`${id}-ours`} className={styles.soft}>Our suggestion: {ours}. We could not read {suggested.length > 1 ? "them" : "this"} from your page.</p>}
      {move && move.type !== "resistance" && read.weightKg !== null && <p className={styles.soft}>We leave out the {read.weightKg} kg. This move has no weight here.</p>}
      <div role="alert" id={`${id}-error`}>{wrong.map(({ part, message }) => <p key={part} className={styles.wrong}>{message}</p>)}</div>
      <Button tone="quiet" aria-label={`Leave out: ${name}`} onClick={() => onChange({ ...row, isOut: true })}>Leave out</Button>
    </li>
  );
}
