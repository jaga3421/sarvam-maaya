"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ChipGroup } from "@/components/ui/ChipGroup";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Stepper, type StepperValue } from "@/components/ui/Stepper";
import { openMicrophone } from "@/live/microphone";
import { deviceKind, isInstalled } from "../push/browser";
import styles from "./lab.module.css";
import { Report, type ReportLine, type ReportWords } from "./Report";
import { micPermission } from "./watch";

export interface MicWords {
  first: string; second: string; restart: string;
  steps: Record<"asking" | "recording" | "playing", string>;
  play: string; refused: string; noRecorder: string;
  prompts: string; promptsHint: string; heard: string; yes: string; no: string;
  report: ReportWords & {
    name: string; installed: string; device: string; round: string; prompts: string; heard: string; unknown: string;
    allowed: string; refused: string; before: string; after: string; size: string; played: string;
  };
}

interface Round { before?: string; after?: string; error?: string; ms: number; bytes: number; type: string; played: boolean }

const RECORD_MS = 3_000;
const ROUNDS = 2;

function record(stream: MediaStream): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const recorder = new MediaRecorder(stream);
    const parts: Blob[] = [];
    recorder.ondataavailable = ({ data }) => parts.push(data);
    recorder.onstop = () => resolve(new Blob(parts, { type: recorder.mimeType }));
    recorder.onerror = () => reject(new Error("recorder"));
    recorder.start();
    setTimeout(() => recorder.state !== "inactive" && recorder.stop(), RECORD_MS);
  });
}

export function MicTest({ words }: { words: MicWords }) {
  // The recording and the player are apart: the player may start and end at any time.
  const [step, setStep] = useState<"asking" | "recording" | null>(null);
  const [isPlaying, setPlaying] = useState(false);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [sound, setSound] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [prompts, setPrompts] = useState<StepperValue>(null);
  const [heard, setHeard] = useState<"yes" | "no" | null>(null);
  const player = useRef<HTMLAudioElement>(null);
  /** The recording under way, one at a time. Aborting it turns its microphone off. */
  const recording = useRef<AbortController | null>(null);

  useEffect(() => () => recording.current?.abort(), []);
  // The recording lives only in this page, and only until the next one.
  useEffect(() => () => void (sound && URL.revokeObjectURL(sound)), [sound]);

  const run = async () => {
    if (recording.current) return;
    const control = (recording.current = new AbortController());
    const { signal } = control;
    setProblem(null);
    setStep("asking");
    const round: Round = { before: await micPermission(), ms: 0, bytes: 0, type: "", played: false };
    const since = performance.now();
    let stream: MediaStream | null = null;
    try {
      stream = await openMicrophone(signal);
      round.ms = Math.round(performance.now() - since);
    } catch (error) {
      round.ms = Math.round(performance.now() - since);
      round.error = error instanceof Error ? error.name : "unknown";
      setProblem(words.refused);
    }
    if (stream) {
      try {
        setStep("recording");
        const blob = await record(stream);
        if (signal.aborted) return;   // the page has gone
        round.bytes = blob.size;
        round.type = blob.type;
        setSound(URL.createObjectURL(blob));
      } catch {
        round.error = "recorder";
        setProblem(words.noRecorder);
      }
    }
    control.abort();
    round.after = await micPermission();
    recording.current = null;
    setRounds((all) => [...all, round]);
    setStep(null);
  };

  const played = () => {
    setPlaying(false);
    setRounds((all) => all.map((round, i) => (i === all.length - 1 ? { ...round, played: true } : round)));
  };
  const restart = () => {
    setRounds([]);
    setSound(null);
    setProblem(null);
    setPrompts(null);
    setHeard(null);
  };
  // Started by the recording itself. If the browser blocks that, the visible player still works.
  useEffect(() => {
    if (sound) player.current?.play().catch(() => {});
  }, [sound]);

  const isDone = rounds.length >= ROUNDS && step === null;
  const r = words.report;
  const say = (round: Round) =>
    [
      round.error ? `${r.refused} (${round.error})` : r.allowed,
      `${round.ms} ms`,
      `${r.before} ${round.before ?? r.unknown}`,
      `${r.after} ${round.after ?? r.unknown}`,
      `${r.size} ${round.bytes} ${round.type}`.trim(),
      `${r.played} ${round.played ? words.yes : words.no}`,
    ].join(", ");
  const lines = (): ReportLine[] => [
    [r.device, deviceKind()],
    [r.installed, isInstalled() ? words.yes : words.no],
    ...rounds.map((round, i): ReportLine => [`${r.round} ${i + 1}`, say(round)]),
    [r.prompts, prompts ?? r.unknown],
    [r.heard, heard ? words[heard] : r.unknown],
  ];

  return (
    <>
      <Button
        onClick={isDone ? restart : () => void run()}
        busy={step !== null}
        busyText={step ? words.steps[step] : undefined}
      >
        {isDone ? words.restart : rounds.length === 0 ? words.first : words.second}
      </Button>
      {problem && <ErrorNote error={{ message: problem, retryable: false }} />}
      {sound && (
        <Card className={styles.stack}>
          <p aria-live="polite">{isPlaying ? words.steps.playing : words.play}</p>
          <audio ref={player} src={sound} controls onPlay={() => setPlaying(true)} onEnded={played} onPause={() => setPlaying(false)} />
        </Card>
      )}
      {isDone && (
        <>
          <Card className={styles.stack}>
            <Stepper label={words.prompts} hint={words.promptsHint} value={prompts} min={0} max={9} onChange={setPrompts} />
            <ChipGroup
              label={words.heard}
              options={[{ value: "yes", label: words.yes }, { value: "no", label: words.no }]}
              value={heard}
              onChange={setHeard}
            />
          </Card>
          <Report name={r.name} lines={lines()} words={r} />
        </>
      )}
    </>
  );
}
