"use client";

import { EXTRA_FIELDS } from "@/domain/library/sizes";
import { type ChangeEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ChipGroup } from "@/components/ui/ChipGroup";
import { ErrorNote } from "@/components/ui/ErrorNote";
import type { DocumentKind, DocumentTest } from "@/contracts/documents";
import { isTakenBack, onPermission, STOPPED } from "../documents/permission";
import { type Problem, problemOf } from "../home/useHome";
import styles from "./lab.module.css";
import { Report, type ReportLine, type ReportWords } from "./Report";
import { useApi } from "../useApi";

export interface PageWords {
  kind: string; kinds: Record<DocumentKind, string>; file: string; reading: string; time: string; raw: string; draft: string; nothing: string; late: string;
  useful: string; invented: string; yes: string; no: string; restart: string;
  report: ReportWords & { name: string; page: string; total: string; quick: string };
}
type Answer = "yes" | "no";
interface Tried { kind: DocumentKind; test: DocumentTest; useful: Answer | null; invented: Answer | null }

const QUICK_MS = 30_000;
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/** Counts only, so that the result can be sent to somebody. */
function count({ reply }: DocumentTest): string {
  if (!reply) return "no answer";
  if (reply.state === "nothing") return reply.problem;
  const { draft } = reply;
  if (draft.kind === "plan") {
    const moves = draft.days.flatMap((day) => day.moves);
    return `${draft.days.length} days, ${moves.length} moves, ${moves.filter((move) => !move.exerciseId).length} unknown, ${moves.filter((move) => move.check).length} to check`;
  }
  if (draft.kind === "log") return `${draft.text.split(". ").length} lines`;
  const values = [draft.heightCm, draft.weightKg, ...EXTRA_FIELDS.map((field) => draft[field])].filter((value) => value != null);
  return `${values.length} values, ${values.filter((value) => value.check).length} to check, date ${draft.date ? "found" : "not found"}`;
}

export function PageTest({ words }: { words: PageWords }) {
  const api = useApi();
  const id = useId();
  const [kind, setKind] = useState<DocumentKind>("measurements");
  const [isReading, setReading] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [tried, setTried] = useState<Tried[]>([]);
  const sending = useRef<AbortController | null>(null);
  useEffect(() => () => sending.current?.abort(), []);
  const [isStopped, setStopped] = useState(false);
  // This test asks for no consent, but the switch on the same page stops it too.
  useEffect(() => onPermission(api, (granted) => {
    const isStopping = !granted && sending.current !== null;
    setStopped(isStopping);
    if (!isStopping) return false;
    sending.current?.abort();
    sending.current = null;
    setReading(false);
    return true;
  }), [api]);

  const read = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || isReading) return;
    setProblem(null);
    setStopped(isTakenBack(api));
    if (isTakenBack(api)) {
      input.value = "";
      return;
    }
    setReading(true);
    const { signal } = (sending.current = new AbortController());
    try {
      const test = await api.testPage(kind, file, signal);
      if (!signal.aborted) setTried((all) => [...all, { kind, test, useful: null, invented: null }]);
    } catch (error) {
      if (!signal.aborted) setProblem(problemOf(error));
    }
    // The same file can be chosen again.
    input.value = "";
    if (signal.aborted) return;
    sending.current = null;
    setReading(false);
  };

  const yesNo = [{ value: "yes" as const, label: words.yes }, { value: "no" as const, label: words.no }];
  const judge = (change: Partial<Tried>) => setTried((all) => all.map((one, i) => (i === all.length - 1 ? { ...one, ...change } : one)));
  const last = tried.at(-1);
  const r = words.report;
  const of = (isGood: (one: Tried) => boolean) => `${tried.filter(isGood).length} / ${tried.length}`;
  const lines: ReportLine[] = [
    [r.total, of(({ useful }) => useful === "yes")],
    [r.quick, of(({ test }) => test.reply !== null && test.ms <= QUICK_MS)],
    ...tried.map(({ kind: one, test, useful, invented }, i): ReportLine => [
      `${r.page} ${i + 1}`,
      `${words.kinds[one]}, ${seconds(test.ms)}, ${count(test)}. ${words.useful} ${useful ? words[useful] : "?"}. ${words.invented} ${invented ? words[invented] : "?"}`,
    ]),
  ];
  return (
    <>
      <Card className={styles.stack}>
        <ChipGroup label={words.kind} options={(["measurements", "plan", "log"] as const).map((value) => ({ value, label: words.kinds[value] }))} value={kind} onChange={setKind} />
        <label htmlFor={id}><b>{words.file}</b></label>
        <input id={id} type="file" accept="image/jpeg,image/png,application/pdf" aria-disabled={isReading} onClick={(event) => isReading && event.preventDefault()} onChange={(event) => void read(event)} />
        <p role="status">{isReading ? words.reading : isStopped && STOPPED}</p>
      </Card>
      {problem && <ErrorNote error={problem} />}
      {last && (
        <Card key={tried.length} className={styles.stack}>
          <h2>{r.page} {tried.length}</h2>
          <p>{words.time}: {seconds(last.test.ms)}</p>
          <div className={styles.beside}>
            {([[words.raw, last.test.copied?.result], [words.draft, last.test.reply?.state === "done" ? last.test.reply.draft : last.test.reply?.problem]] as const)
              .map(([title, value]) => (
                <div key={title}><h3>{title}</h3><pre className={styles.report}>{value ? JSON.stringify(value, null, 2) : last.test.reply ? words.nothing : words.late}</pre></div>
              ))}
          </div>
          <ChipGroup label={words.useful} options={yesNo} value={last.useful} onChange={(useful) => judge({ useful })} />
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
