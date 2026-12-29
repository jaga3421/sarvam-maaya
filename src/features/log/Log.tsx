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
import type { DraftEntry, LogDraft } from "@/contracts/logs";
import type { LogSaved } from "@/contracts/workouts";
import { NOTE_CHECK_TEXT } from "@/domain/notices";
import { painWords } from "@/domain/pain-words";
import type { BodyArea, Felt } from "@/domain/types";
import { unlockSound } from "@/live/sound";
import { type Problem, problemOf } from "../home/useHome";
import { GoHome } from "../live/actions";
import { PainAdvice } from "../pain/PainAdvice";
import { type Pain, PainQuestions } from "../pain/PainQuestions";
import { ReportNote } from "../pain/ReportNote";
import { sendPain, soon } from "../pain/send";
import { useApi } from "../useApi";
import { advance, currentMove, type DoneSets, lastSet, lastSkipped, type ProgressEvent } from "../workout/progress";
import { clearProgress, readProgress, writeProgress } from "../workout/storage";
import styles from "./log.module.css";
import { FromPhoto } from "../documents/FromPhoto";
import { MoveFields } from "./MoveFields";
import { ReadNote } from "./ReadNote";
import { FEELINGS, hearSets, isSameLog, type MoveRow, readRows, rowsOf, type Wrong } from "./rows";
import { entriesOf, markDoubts } from "./second-look";
import { UnknownMove } from "./UnknownMove";
import { useSecondLook } from "./useSecondLook";
import { type Listening, VoiceNote } from "./VoiceNote";

const MOST_NOTE = 500;
const PHOTO = {
  reading: "Filling in your sets…",
  done: "Your sets from the photo are filled in. Please check them.",
  failed: "We could not make sets out of this page. Say them, or type them.",
};
/** Said when Confirm was tapped before the words of the person were in the log. */
const EARLY = {
  recording: "We are still listening. Tap Stop first, then check your numbers.",
  writing: "One moment. We are still writing down what you said.",
  over: "Check your numbers, then confirm.",
};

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
  const api = useApi();
  // Also what a camera or the test page has saved meanwhile.
  const [progress] = useState(() => {
    const kept = readProgress(workout.id);
    return advance({ ...kept, done: done ?? kept.done }, { type: "synced", workout });
  });
  const [rows, setRows] = useState(() => rowsOf(workout, progress.done));
  const [note, setNote] = useState("");
  const [{ value: felt, isHeard: isFeltHeard }, setFelt] = useState<{ value: Felt | null; isHeard: boolean }>({ value: null, isHeard: false });
  const [wrong, setWrong] = useState<Wrong[]>([]);
  const [isEmpty, setEmpty] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** `saves`: the answer goes on with Confirm. `isGuess`: nobody asked for this, the words sounded like pain. */
  const [asking, setAsking] = useState<{ guess: BodyArea | null; saves: boolean; isGuess: boolean } | null>(null);
  const [isReporting, setReporting] = useState(false);
  /** `saves`: the question came with Confirm. */
  const [pain, setPain] = useState<(Pain & { saves: boolean }) | null>(null);
  const [ending, setEnding] = useState<"urgent" | "skipped" | null>(null);
  const [wantsForm, setWantsForm] = useState(done === null || Object.values(progress.done).some((sets) => sets.length > 0));
  /** The words about pain that were answered already. Changing the note asks again. */
  const answered = useRef<string | null>(null);
  /** What was said since the last answer about pain, when the word list found nothing in it. */
  const heardWords = useRef<string[]>([]);
  /** One request for each text, also when Confirm asks again. */
  const senses = useRef(new Map<string, Promise<boolean>>());
  const [isChecking, setChecking] = useState(false);
  /** What to do with the answer about the words. Null when the page is gone, so nothing is saved after that. */
  const onSensed = useRef<((answer: { ask: boolean; saves: boolean }) => void) | null>(null);
  const [saved, setSaved] = useState<LogSaved | null>(null);
  /** Counts up when the person must be led to what stopped the log. */
  const [stops, setStops] = useState(0);
  const [listening, setListening] = useState<Listening>(null);
  const [isEarly, setEarly] = useState(false);
  const isHeardSettled = useSettled(listening ?? "none");
  const [isUnused, setUnused] = useState(false);
  const [photo, setPhoto] = useState<keyof typeof PHOTO | null>(null);
  const [voice, setVoice] = useState<{ heard: string; isUnreadable: boolean } | null>(null);
  const [unknown, setUnknown] = useState<DraftEntry[]>([]);
  const [isUnknownAsked, setUnknownAsked] = useState(false);
  /** What the careful second reading of a voice note heard. It marks and offers, and changes nothing. */
  const [reread, setReread] = useState<{ felt: Felt | null } | null>(null);
  const secondLook = useSecondLook(workout.id);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (stops === 0) return;
    const box = form.current?.querySelector<HTMLElement>("[aria-invalid]");
    const target = box ?? form.current?.querySelector<HTMLElement>("[type=submit]");
    target?.focus({ preventScroll: true });
    // The message of a box is below the sets of its move, and the other ones are above the button.
    document.getElementById(box?.getAttribute("aria-describedby")?.split(" ")[0] ?? "")?.scrollIntoView({ block: "center" });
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

  const soundsLikePain = (text: string): Promise<boolean> => {
    const known = senses.current.get(text) ?? api.soundsLikePain(text);
    senses.current.set(text, known);
    return known;
  };
  const fillIn = (entries: DraftEntry[]) => {
    setRows((all) => entries.reduce(hearSets, all));
    setUnknown((all) => [...all, ...entries.filter(({ exerciseId }) => exerciseId === null)]);
    setWrong([]);
    setEmpty(false);
  };
  const fill = ({ entries, felt: heardFelt, note: heardNote, heard, problem: trouble }: LogDraft) => {
    if (trouble === "empty") return;
    setVoice({ heard, isUnreadable: trouble === "unreadable" });
    fillIn(entries);
    if (heardFelt) setFelt((old) => (old.value === null || old.isHeard ? { value: heardFelt, isHeard: true } : old));
    // Added to what is there already, never instead of it.
    if (heardNote) setNote((old) => (old.includes(heardNote) ? old : [old.trim(), heardNote].filter(Boolean).join("\n").slice(0, MOST_NOTE)));
  };
  /** Behind the page, for up to 18 seconds. Confirm ends it. */
  const lookAgain = async ({ heard, entries }: LogDraft) => {
    const reading = await secondLook.look(heard);
    if (!reading) return;
    setRows((all) => markDoubts(all, entries, reading));
    setReread({ felt: reading.felt });
    // Only while nobody has answered the question about these words.
    if (reading.pain && heardWords.current.includes(heard.trim())) onSensed.current?.({ ask: true, saves: false });
  };
  /** The lines of a photo, read like a typed note. Every number is marked, to be checked. */
  const readPhoto = async (text: string) => {
    const hint = painWords(text);
    if (hint && !asking) setAsking({ guess: hint.area, saves: false, isGuess: true });
    setPhoto("reading");
    const reading = await secondLook.look(text, true);
    if (reading === undefined) return setPhoto(null);
    if (reading) fillIn(entriesOf(reading));
    setPhoto(reading?.moves.some(({ sets }) => sets.length > 0) ? "done" : "failed");
  };
  const hear = (draft: LogDraft) => {
    if (draft.painGuess && !asking) setAsking({ guess: draft.painGuess.area, saves: false, isGuess: true });
    else if (!draft.painGuess && draft.heard.trim() && draft.problem !== "empty") {
      const words = draft.heard.trim();
      heardWords.current.push(words);
      // Nothing waits for this. If Confirm comes first, it waits for the same answer. Not when the person has answered since.
      void soundsLikePain(words).then((ask) => ask && heardWords.current.includes(words) && onSensed.current?.({ ask, saves: false }));
    }
    fill(draft);
    setReread(null);
    if (draft.heard.trim() && draft.problem !== "empty") void lookAgain(draft);
    return { isEmpty: draft.problem === "empty" };
  };

  // The day closed it before it was confirmed.
  const isPast = workout.state === "done" || (workout.state === "skipped" && workout.reason === "day_passed");
  const canSkip = workout.state === "planned" || workout.state === "confirmed";
  const canGoOn = done !== null && currentMove(workout.items, progress) !== -1;
  // The last tap in the workout can have been a wrong one, and it led here.
  const skipped = done !== null && !canGoOn ? lastSkipped(workout.items, progress) : undefined;
  const last = done !== null && !canGoOn ? lastSet(workout.items, progress) : null;
  const goBack = (event: ProgressEvent) => {
    writeProgress(workout.id, advance(progress, event));
    onBack();
  };
  const waysBack = (tone: "main" | "quiet") => (
    <>
      {canGoOn && <Button tone={tone} disabled={isBusy || isChecking} onClick={onBack}>Back to the workout</Button>}
      {skipped && (
        <Button tone={tone} disabled={isBusy || isChecking} onClick={() => goBack({ type: "unskip", exerciseId: skipped.exerciseId })}>Back to {skipped.name}</Button>
      )}
      {last && (
        <Button tone={tone} disabled={isBusy || isChecking} onClick={() => goBack({ type: "undo" })}>Take back set {last.number} of {last.move.name}</Button>
      )}
    </>
  );
  // What takes the place of "Set 2 done" here must not get its second tap.
  const page = `${styles.log} ${useSettled("log") ? "" : styles.settling}`;

  /** Saves the log, once. After a failure everything stays as it is, and a second try cannot log twice. */
  const save = async () => {
    const { entries } = readRows(rows);
    secondLook.stop();
    setBusy(true);
    setProblem(null);
    try {
      const kept = await api.sendLog(workout.id, {
        entries, ...(note.trim() && { note: note.trim() }), ...(felt && { felt }), source: voice ? "voice" : "typed",
      });
      clearProgress(workout.id);
      setSaved(kept);
      setBusy(false);
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  };

  /** Saves, or leads to what still stops the log. */
  const saveOrShow = () => {
    const read = readRows(rows);
    setWrong(read.wrong);
    if (read.wrong.length > 0 || unknown.length > 0) setStops((count) => count + 1);
    else if (read.entries.length > 0) void save();
    else setEmpty(true);
  };

  // Set after each render, because numbers can change while the words are checked.
  useEffect(() => {
    onSensed.current = ({ ask, saves }) => {
      if (saves) setChecking(false);
      // Another question or a new recording came first. Confirm looks at the words again.
      if (isAway || ending || listening !== null || (!saves && (isBusy || isChecking || saved))) return;
      if (ask) setAsking({ guess: null, saves, isGuess: true });
      else if (saves) saveOrShow();
    };
    return () => {
      onSensed.current = null;
    };
  });

  const confirm = (event: FormEvent) => {
    event.preventDefault();
    if (isBusy || isChecking || saved) return;
    unlockSound();   // so that the second call can be heard
    const read = readRows(rows);
    const hint = answered.current === note ? null : painWords(note);
    // What was said has to be seen before it is saved. A second tap must not save it just as it arrives.
    if (listening !== null) setEarly(true);
    else if (!isHeardSettled) return;
    else {
      setEarly(false);
      setWrong(read.wrong);
      setUnknownAsked(unknown.length > 0);
      setEmpty(read.wrong.length === 0 && read.entries.length === 0);
    }
    // Before anything else: whoever writes about their chest is asked even when a number is missing.
    if (hint) return setAsking({ guess: hint.area, saves: listening === null, isGuess: true });
    if (listening !== null) return;
    secondLook.stop();
    const words = [...heardWords.current, ...(answered.current === note ? [] : [note.trim()])].filter(Boolean);
    if (words.length === 0) return saveOrShow();
    setChecking(true);
    void Promise.all(words.map(soundsLikePain)).then((all) => onSensed.current?.({ ask: all.includes(true), saves: true }));
  };
  const setAnswered = () => {
    answered.current = note;
    heardWords.current = [];
  };

  const report = async (told: Pain) => {
    setAnswered();
    setReporting(true);
    const saves = asking?.saves ?? false;
    if (told.urgent) {
      // Nothing waits for this, and nothing else is saved.
      void sendPain(owner, { ...told, source: "log" }, workout.id);
      clearProgress(workout.id);
    } else {
      const read = readRows(rows);
      const isReady = saves && read.wrong.length === 0 && unknown.length === 0 && read.entries.length > 0;
      // Side by side, so that neither can keep the other from being saved. The server takes them in any order.
      await soon(Promise.all([sendPain(owner, { ...told, source: "log" }, workout.id), isReady && save()]));
    }
    setReporting(false);
    setAsking(null);
    setPain({ ...told, saves });
  };
  const nothingHurts = () => {
    setAnswered();
    setAsking(null);
    if (!asking?.saves) return;
    const read = readRows(rows);
    if (read.wrong.length === 0 && unknown.length === 0 && read.entries.length > 0) void save();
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
  const isSaving = isBusy || isChecking || saved !== null;
  const skipButton = canSkip && (
    <Button tone="quiet" disabled={isBusy || isChecking} onClick={() => void skip()}>Skip this workout</Button>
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

  const otherFelt = reread?.felt && reread.felt !== felt ? FEELINGS.find(({ value }) => value === reread.felt)?.label : undefined;
  const isFeltUnsure = isFeltHeard && otherFelt !== undefined;
  const hasChoice = reread !== null && rows.some(({ sets }) => sets.some(({ said }) => said));
  const change = (index: number, row: MoveRow) => {
    setRows((all) => all.map((old, i) => (i === index ? row : old)));
    setWrong((all) => all.filter(({ move }) => move !== index));
    setEmpty(false);
  };
  return (
    <main className={page}>
      <form ref={form} onSubmit={confirm} noValidate>
        <FocusHeading>How did it go?</FocusHeading>
        {isPast && <p>This is your workout from yesterday.</p>}
        <p>Check your numbers. Leave a set empty if you did not do it.</p>
        <ReportNote />
        <VoiceNote
          isBlocked={isAway || isBusy || isChecking}
          send={(recording, signal) => api.parseNote(workout.id, recording, signal)}
          onHeard={hear}
          onListening={(now) => {
            setListening(now);
            if (now === "recording") setEarly(false);
          }}
          wasUnused={isUnused}
          onUnused={setUnused}
        />
        <FromPhoto kind="log" onDraft={(page) => page.kind === "log" && void readPhoto(page.text)} />
        <p role="status">{photo && PHOTO[photo]}</p>
        <div role="status">
          {voice && <p className={styles.said}>You said: “{voice.heard}”</p>}
          {voice?.isUnreadable && <p>We could not find the numbers in that. Your words are in the note. Type the numbers instead.</p>}
          {hasChoice && <p>We read your words once more. Check the marked numbers.</p>}
        </div>
        {unknown.map((entry, i) => (
          <UnknownMove
            key={`${entry.said}${i}`}
            entry={entry}
            rows={rows}
            isAsked={isUnknownAsked}
            onChoose={(exerciseId) => {
              setRows((all) => hearSets(all, { ...entry, exerciseId, check: false }));
              setUnknown((all) => all.filter((one) => one !== entry));
              setEmpty(false);
            }}
            onRemove={() => setUnknown((all) => all.filter((one) => one !== entry))}
          />
        ))}
        {rows.map((row, i) => (
          <MoveFields key={row.exerciseId} row={row} wrong={wrong.filter(({ move }) => move === i)} onChange={(next) => change(i, next)} />
        ))}
        <ChipGroup label="How did it feel? (optional)" options={FEELINGS} value={felt} onChange={(value) => setFelt({ value, isHeard: false })} />
        {isFeltHeard && <small className={isFeltUnsure ? styles.unsure : styles.heard}>{isFeltUnsure ? `Heard. Is this right? It could also be “${otherFelt}”.` : "Heard"}</small>}
        {felt === null && otherFelt && <small className={styles.unsure}>You may have said “{otherFelt}”.</small>}
        <FieldFrame label="Note (optional)" hint={NOTE_CHECK_TEXT}>
          {(ids) => <textarea {...ids} className={styles.note} rows={3} maxLength={MOST_NOTE} readOnly={isChecking} value={note} onChange={(event) => setNote(event.target.value)} />}
        </FieldFrame>
        <ReadNote note={note} isBlocked={isBusy || isChecking || listening !== null} look={secondLook.look} onRead={(reading) => {
          fillIn(entriesOf(reading));
          setReread({ felt: reading.felt });
        }} />
        <div role="alert">{isEmpty && <p className={styles.empty}>Enter at least one set to save your workout.</p>}</div>
        <div role="status">{isEarly && <p>{EARLY[listening ?? "over"]}</p>}</div>
        {problem && <ErrorNote error={problem} />}
        <Button type="submit" className={styles.confirm} busy={isSaving || (listening === null && !isHeardSettled)} busyText={isSaving ? "Saving…" : undefined}>Confirm and save</Button>
        <div className={styles.more}>
          {waysBack("quiet")}
          <Button tone="quiet" data-always disabled={isBusy} onClick={() => setAsking({ guess: null, saves: false, isGuess: false })}>Something hurts</Button>
          {isEmpty && skipButton}
        </div>
        <GoHome />
      </form>
      <Sheet keepHistory open={asking !== null} title={asking?.isGuess ? "Did something hurt?" : "Something hurts"} onClose={() => setAsking(null)}>
        {asking && (
          <>
            {asking.isGuess && <p>We ask because of your note.</p>}
            <PainQuestions guess={asking.guess} onReport={report} />
            {asking.isGuess && <Button tone="quiet" disabled={isReporting} onClick={nothingHurts}>No, nothing hurts</Button>}
          </>
        )}
      </Sheet>
    </main>
  );
}
