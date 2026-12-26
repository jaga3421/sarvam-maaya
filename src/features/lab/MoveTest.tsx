"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorNote } from "@/components/ui/ErrorNote";
import type { CallTicket } from "@/contracts/calls";
import { type CallSession, type Ending, startSession } from "@/live/call-session";
import { openMicrophone } from "@/live/microphone";
import { ApiError } from "../api";
import styles from "./lab.module.css";
import { Report, type ReportLine, type ReportWords } from "./Report";
import { useApi } from "../useApi";

export interface MoveWords {
  start: string; hangUp: string; title: string; workout: string; changes: string; noChanges: string;
  states: Record<"asking" | "ringing" | "connecting" | "live", string>;
  problems: Record<"mic" | "ring" | "scripted" | "other", string>;
  report: ReportWords & { name: string; before: string; change: string; none: string; length: string; endedBy: string };
}

interface Change { at: number; when: string }
type Shown = keyof MoveWords["states"];

const LOOK_MS = 1_000;
const RING_TRIES = 25;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A real live call about this person's own workout. It shows the time as the server has it, and each change of it. */
export function MoveTest({ words, isReady }: { words: MoveWords; isReady: boolean }) {
  const api = useApi();
  const [state, setState] = useState<Shown | null>(null);
  const [when, setWhen] = useState("");
  const [changes, setChanges] = useState<Change[]>([]);
  const [lines, setLines] = useState<{ coach?: string; you?: string }>({});
  const [problem, setProblem] = useState("");
  const [report, setReport] = useState<ReportLine[] | null>(null);
  const stop = useRef<AbortController | null>(null);
  const session = useRef<CallSession | null>(null);

  useEffect(() => {
    const leave = () => {
      if (session.current) session.current.leave();
      else stop.current?.abort();
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);

  const run = async () => {
    const control = (stop.current = new AbortController());
    const { signal } = control;
    setState("asking");
    setChanges([]);
    setLines({});
    setProblem("");
    setReport(null);
    // Our own stream is only for the question. The engine opens the one it uses.
    const mic = new AbortController();
    signal.addEventListener("abort", () => mic.abort());
    let failure: keyof MoveWords["problems"] = "mic";
    try {
      await openMicrophone(mic.signal);
      failure = "other";
      setState("ringing");
      const { call } = await api.createCall({ kind: "pre_workout", delaySeconds: 0 });
      failure = "ring";
      for (let tries = 0; ; tries++) {
        signal.throwIfAborted();
        if ((await api.getActiveCall()).call?.state === "ringing") break;
        if (tries === RING_TRIES) throw new Error("no ring");
        await pause(LOOK_MS);
      }
      signal.throwIfAborted();
      failure = "other";
      setState("connecting");
      await talk(call.id, control, mic);
    } catch (error) {
      if (!signal.aborted) setProblem(error instanceof ApiError ? error.message : words.problems[failure]);
    } finally {
      mic.abort();
      session.current = null;
      setState(null);
    }
  };

  const talk = async (callId: string, control: AbortController, mic: AbortController) => {
    const seen: Change[] = [];
    let first = "";
    let last = "";
    let startedAt = 0;
    let isScripted = false;
    let isOver = false;
    const look = async () => {
      const { call: { workout } } = await api.getCall(callId);
      const now = `${workout.when}, ${workout.state}`;
      if (!first) first = now;
      else if (now !== last) {
        seen.push({ at: startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0, when: now });
        setChanges([...seen]);
      }
      last = now;
      setWhen(now);
    };
    const watch = async () => {
      while (!isOver) {
        await look().catch(() => {});
        await pause(LOOK_MS);
      }
    };
    await look();
    const ending = await new Promise<Ending>((resolve) => {
      session.current = startSession({
        answer: (body) => api.answer(callId, body),
        connected: (interactionId) => api.connected(callId, { ...(interactionId && { interactionId }) }),
        finish: (body) => api.finish(callId, body),
        async engineFor(ticket: CallTicket) {
          isScripted = ticket.engine === "scripted";
          return isScripted ? null : (await import("@/live/engines/voice-agent")).voiceAgentEngine();
        },
      }, "granted", {
        state: () => {},
        level: () => {},
        changed: () => {},
        line: ({ who, text }) => setLines((now) => ({ ...now, [who]: text })),
        live() {
          startedAt = Date.now();
          mic.abort();
          setState("live");
          void watch();
        },
        wrapUp: () => {},
        over: resolve,
      }, control);
    });
    isOver = true;
    if (isScripted) return setProblem(words.problems.scripted);
    if (!startedAt) {
      if (ending.by !== "user") setProblem(words.problems.other);
      return;
    }
    const length = Math.round((Date.now() - startedAt) / 1000);
    // A change can be saved with the last words.
    await look().catch(() => {});
    const r = words.report;
    setReport([
      [r.before, first],
      ...(seen.length ? seen.map((change): ReportLine => [`${r.change} ${change.at} s`, change.when]) : [[r.change, r.none] as const]),
      [r.length, length],
      [r.endedBy, ending.by],
    ]);
  };

  return (
    <>
      {state === null ? (
        <Button disabled={!isReady} onClick={() => void run()}>{words.start}</Button>
      ) : (
        <Card className={styles.stack}>
          <h2>{words.title}</h2>
          <p className={styles.state} role="status">{words.states[state]}</p>
          {when && <p>{words.workout} <b>{when}</b></p>}
          {state === "live" && (
            <>
              <p>{words.changes}</p>
              {changes.length === 0 ? <p>{words.noChanges}</p> : (
                <ol className={styles.steps}>
                  {changes.map((change, i) => <li key={i}>{change.at} s: <b>{change.when}</b></li>)}
                </ol>
              )}
              {lines.you && <p>{lines.you}</p>}
              {lines.coach && <p><b>{lines.coach}</b></p>}
            </>
          )}
          <Button tone="danger" onClick={() => (session.current ? session.current.hangUp() : stop.current?.abort())}>{words.hangUp}</Button>
        </Card>
      )}
      {problem && <ErrorNote error={{ message: problem, retryable: false }} />}
      {report && <Report name={words.report.name} lines={report} words={words.report} />}
    </>
  );
}
