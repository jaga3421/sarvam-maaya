"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ChipGroup } from "@/components/ui/ChipGroup";
import { ErrorNote } from "@/components/ui/ErrorNote";
import type { WorkoutView } from "@/contracts/calls";
import type { DictateTest } from "@/contracts/logs";
import { type Problem, problemOf } from "../home/useHome";
import { VoiceNote } from "../log/VoiceNote";
import styles from "./lab.module.css";
import { Report, type ReportLine, type ReportWords } from "./Report";
import { useApi } from "../useApi";

export interface NoteWords {
  loading: string; none: string; transcript: string; output: string; draft: string; nothing: string;
  right: string; yes: string; no: string; invented: string; restart: string;
  report: ReportWords & { name: string; note: string; total: string; numbers: string };
}
type Answer = "yes" | "no";
interface Tried { reply: DictateTest; right: Answer | null; invented: Answer | null }

/** Numbers only, so that the result can be sent to somebody. */
const count = ({ draft }: DictateTest): string => {
  const sets = draft.entries.flatMap((entry) => entry.sets);
  return `${draft.entries.length} moves, ${sets.length} sets, ${sets.filter((set) => set.check).length} to check${draft.problem ? `, ${draft.problem}` : ""}`;
};

export function NoteTest({ words }: { words: NoteWords }) {
  const api = useApi();
  const [workout, setWorkout] = useState<WorkoutView | null | undefined>(undefined);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [tried, setTried] = useState<Tried[]>([]);

  useEffect(() => {
    let isShown = true;
    api.getLive().then((live) => isShown && setWorkout(live.workout), (error) => isShown && setProblem(problemOf(error)));
    return () => void (isShown = false);
  }, [api]);

  const yesNo = [{ value: "yes" as const, label: words.yes }, { value: "no" as const, label: words.no }];
  const judge = (change: Partial<Tried>) => setTried((all) => all.map((one, i) => (i === all.length - 1 ? { ...one, ...change } : one)));
  const last = tried.at(-1);
  const r = words.report;
  const lines: ReportLine[] = [
    [r.total, `${tried.filter(({ right }) => right === "yes").length} / ${tried.length}`],
    ...tried.map(({ reply, right, invented }, i): ReportLine =>
      [`${r.note} ${i + 1}`, `${words.right} ${right ? words[right] : "?"}, ${words.invented} ${invented ? words[invented] : "?"}, ${r.numbers} ${count(reply)}`]),
  ];
  return (
    <>
      {workout === undefined && !problem && <p>{words.loading}</p>}
      {workout === null && <p>{words.none}</p>}
      {problem && <ErrorNote error={problem} />}
      {workout && (
        <VoiceNote
          isBlocked={false}
          send={(recording, signal) => api.testNote(workout.id, recording, signal)}
          onHeard={(reply) => {
            setTried((all) => [...all, { reply, right: null, invented: null }]);
            return { isEmpty: false };
          }}
        />
      )}
      {last && (
        <Card key={tried.length} className={styles.stack}>
          <h2>{r.note} {tried.length}</h2>
          <div className={styles.beside}>
            {[[words.transcript, last.reply.heard.transcript], [words.output, last.reply.heard.output?.text], [words.draft, JSON.stringify(last.reply.draft, null, 2)]]
              .map(([title, text]) => <div key={title}><h3>{title}</h3><pre className={styles.report}>{text || words.nothing}</pre></div>)}
          </div>
          <ChipGroup label={words.right} options={yesNo} value={last.right} onChange={(right) => judge({ right })} />
          <ChipGroup label={words.invented} options={yesNo} value={last.invented} onChange={(invented) => judge({ invented })} />
        </Card>
      )}
      {tried.length > 0 && (
        <>
          <Report name={r.name} lines={lines} words={r} />
          <Button tone="quiet" onClick={() => setTried([])}>{words.restart}</Button>
        </>
      )}
    </>
  );
}
