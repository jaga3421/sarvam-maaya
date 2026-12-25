"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorNote } from "@/components/ui/ErrorNote";
import type { CallTicket } from "@/contracts/calls";
import type { StartProblem } from "@/live/engines/voice-agent";
import type { CallEngine, EngineEvents } from "@/live/engines/types";
import { unlessAborted } from "@/live/abort";
import { openMicrophone } from "@/live/microphone";
import styles from "./lab.module.css";
import { Report, type ReportLine, type ReportWords } from "./Report";
import { watchPage } from "./watch";

// Every text comes from the page as a prop. The scripts of a page can reach people who may not open it.
export interface VoiceWords {
  start: string; startAgain: string; hangUp: string; mute: string; unmute: string;
  live: string; seconds: string; coach: string; you: string; searching: string;
  states: Record<"asking" | "connecting" | "listening" | "speaking" | "thinking", string>;
  problems: Record<StartProblem, string>;
  report: ReportWords & {
    name: string; connected: string; yes: string; no: string; interaction: string; length: string; endedBy: string;
    states: string; lines: string; host: string; mic: string; micUndecided: string; scripts: string; scriptsUnread: string; scriptsWithWord: string;
    scriptsWithValue: string; requests: string; requestsWithKey: string; none: string;
  };
}

type End = Parameters<EngineEvents["ended"]>[0];
type Shown = keyof VoiceWords["states"];

export function VoiceTest({ ticket, words }: { ticket: CallTicket; words: VoiceWords }) {
  const [state, setState] = useState<Shown | null>(null);
  const [isSearching, setSearching] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [isMuted, setMuted] = useState(false);
  const [lines, setLines] = useState<{ who: "coach" | "you"; text: string }[]>([]);
  const [problem, setProblem] = useState<StartProblem | null>(null);
  const [report, setReport] = useState<ReportLine[] | null>(null);
  const engine = useRef<CallEngine | null>(null);
  /** Lasts from the tap until the call is over. Aborting it ends everything the tap began. */
  const call = useRef<AbortController | null>(null);
  const card = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => () => call.current?.abort(), []);

  // The button that was tapped goes away, so the focus moves to what takes its place.
  const isRunning = state !== null;
  const isOver = report !== null && !isSearching;
  useEffect(() => {
    if (isRunning) card.current?.focus();
    else if (isOver) button.current?.focus();
  }, [isRunning, isOver]);

  const run = async () => {
    const control = (call.current = new AbortController());
    const { signal } = control;
    setState("asking");
    setProblem(null);
    setReport(null);
    setLines([]);
    setSeconds(0);
    setMuted(false);

    const page = watchPage();
    const states: string[] = [];
    const heard = { coach: 0, you: 0 };
    let interactionId: string | undefined;
    let connectedAt: number | null = null;
    let length = 0;
    let end: End | null = null;
    let failure: StartProblem | null = null;
    let clock: ReturnType<typeof setInterval> | undefined;
    // Our own stream is only for the question. The engine opens the one it uses.
    const mic = new AbortController();
    signal.addEventListener("abort", () => mic.abort());

    try {
      try {
        await openMicrophone(mic.signal);
      } catch {
        if (signal.aborted) end = { by: "user" };
        else failure = "mic";
        return;
      }
      const { voiceAgentEngine } = await unlessAborted(signal, import("@/live/engines/voice-agent"));
      const current = voiceAgentEngine({ lab: true });
      engine.current = current;
      const over = new Promise<End>((resolve) => {
        const on: EngineEvents = {
          state: (next) => {
            if (states.at(-1) !== next) states.push(next);
            setState(next);
          },
          connected: (id) => {
            interactionId = id;
            const since = (connectedAt = performance.now());
            mic.abort();
            clock = setInterval(() => {
              const passed = Math.floor((performance.now() - since) / 1000);
              setSeconds(passed);
              if (passed >= ticket.maxSeconds) void current.stop();
            }, 250);
          },
          line: (line) => {
            heard[line.who]++;
            setLines((all) => [...all, line].slice(-30));
          },
          level: setLevel,
          changed: () => {},
          ended: resolve,
        };
        current.start(ticket, on, signal).catch((error: { reason?: StartProblem }) => {
          failure = error.reason ?? "network";
          resolve({ by: "error" });
        });
      });
      end = await over;
      if (connectedAt !== null) length = Math.round((performance.now() - connectedAt) / 1000);
    } catch {
      if (signal.aborted) end = { by: "user" };
      else failure = "network";   // the engine's own file did not load
    } finally {
      clearInterval(clock);
      control.abort();
      engine.current = null;
      setState(null);
      setLevel(0);
      setSearching(true);
      const found = await page.finish();
      setSearching(false);
      setProblem(failure);
      const r = words.report;
      setReport([
        [r.connected, connectedAt === null ? `${r.no}${failure ? ` (${failure})` : ""}` : r.yes],
        [r.interaction, interactionId ?? r.none],
        [r.length, length],
        [r.endedBy, failure || !end ? r.none : [end.by, end.reason].filter(Boolean).join(", ")],
        [r.states, states.length > 12 ? `${states.slice(0, 12).join(", ")} +${states.length - 12}` : states.join(", ") || r.none],
        [r.lines, `${heard.coach} / ${heard.you}`],
        [r.host, found.socketHost ?? r.none],
        [r.mic, found.micRequests],
        [r.micUndecided, found.micUndecided],
        [r.requests, found.requests],
        [r.requestsWithKey, found.requestsWithKey],
        [r.scripts, found.scripts],
        [r.scriptsUnread, found.scriptsUnread],
        [r.scriptsWithWord, found.scriptsWithWord],
        [r.scriptsWithValue, found.scriptsWithValue],
      ]);
    }
  };

  const toggleMute = () => {
    engine.current?.setMuted(!isMuted);
    setMuted(!isMuted);
  };
  const isLive = state !== null && state !== "asking" && state !== "connecting";

  return (
    <>
      {state === null ? (
        <Button ref={button} onClick={() => void run()} busy={isSearching} busyText={words.searching}>
          {report ? words.startAgain : words.start}
        </Button>
      ) : (
        <Card ref={card} tabIndex={-1} className={`${styles.stack} ${styles.live}`}>
          <h2>{words.live}</h2>
          <p className={styles.state} aria-live="polite">
            {words.states[state]}
          </p>
          <div className={styles.meter} aria-hidden="true">
            <span style={{ transform: `scaleX(${level})` }} />
          </div>
          <p>
            {words.seconds} <b>{seconds}</b>
          </p>
          <div className={styles.row}>
            {isLive && (
              <Button tone="plain" onClick={toggleMute}>
                {isMuted ? words.unmute : words.mute}
              </Button>
            )}
            <Button tone="danger" onClick={() => call.current?.abort()}>
              {words.hangUp}
            </Button>
          </div>
        </Card>
      )}
      {problem && <ErrorNote error={{ message: words.problems[problem], retryable: false }} />}
      {lines.length > 0 && (
        <Card className={styles.stack}>
          {lines.map((line, i) => (
            <p key={i}>
              <b>{words[line.who]}:</b> {line.text}
            </p>
          ))}
        </Card>
      )}
      {report && <Report name={words.report.name} lines={report} words={words.report} />}
    </>
  );
}
