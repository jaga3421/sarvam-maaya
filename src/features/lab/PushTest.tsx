"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ChipGroup } from "@/components/ui/ChipGroup";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Stepper, type StepperValue } from "@/components/ui/Stepper";
import type { DeviceStates } from "@/contracts/devices";
import { type Problem, problemOf } from "../home/useHome";
import { deviceKind, isInstalled } from "../push/browser";
import { turnOn } from "../push/Notifications";
import { permission } from "../push/subscription";
import { requestFor } from "../request";
import { Report, type ReportLine, type ReportWords } from "./Report";
import styles from "./lab.module.css";
import { useApi } from "../useApi";

export interface PushWords {
  subscribe: string; subscribing: string; subscribed: string; refused: string;
  ring: string; asking: string; waiting: string; restart: string;
  arrived: string; arrivedHint: string; opened: string; yes: string; no: string;
  report: ReportWords & {
    name: string; device: string; installed: string; permission: string; ring: string; status: string; noStatus: string;
    arrived: string; opened: string; unknown: string;
  };
}

interface Round { ringsAt: number; /** What the push service said for each device. */ statuses?: string[] }

const DELAY = 20;
const ROUNDS = 3;
/** The push service has 8 seconds to answer. */
const ANSWERED_MS = 9_000;
// A tap on the notification leaves this page, and a phone may close the app meanwhile. Holds times and codes only.
const KEY = "maaya.lab.push";

function readRounds(): Round[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? (saved as Round[]).filter((round) => typeof round?.ringsAt === "number") : [];
  } catch {
    return [];
  }
}

export function PushTest({ words }: { words: PushWords }) {
  const api = useApi();
  const [rounds, setRounds] = useState<Round[]>([]);
  const [allowed, setAllowed] = useState<string | null>(null);
  const [isOn, setIsOn] = useState(false);
  const [busy, setBusy] = useState<"subscribe" | "ring" | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [arrived, setArrived] = useState<StepperValue>(null);
  const [opened, setOpened] = useState<"yes" | "no" | null>(null);

  const keep = (next: Round[]) => {
    setRounds(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch { /* then the result lasts as long as the page */ }
  };

  const look = useEffectEvent(async (isFirst: boolean) => {
    const known = isFirst ? readRounds() : rounds;
    if (isFirst) {
      setRounds(known);
      setAllowed(permission());
    }
    const last = known.at(-1);
    if (!last || last.statuses || Date.now() < last.ringsAt + ANSWERED_MS) return;
    try {
      const { devices } = await requestFor(api.owner)<DeviceStates>("GET", "/devices");
      const statuses = devices.map(({ platform, lastStatus }) => `${platform} ${lastStatus ?? words.report.noStatus}`);
      keep([...known.slice(0, -1), { ...last, statuses }]);
    } catch (error) {
      setProblem(problemOf(error));
    }
  });
  useEffect(() => {
    const first = setTimeout(() => void look(true), 0);
    const timer = setInterval(() => void look(false), 2_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  const subscribe = async () => {
    setBusy("subscribe");
    const works = await turnOn(api.owner);
    setIsOn(works);
    setAllowed(permission());
    setProblem(works ? null : { message: words.refused, retryable: false });
    setBusy(null);
  };
  const ring = async () => {
    setBusy("ring");
    setProblem(null);
    try {
      await api.createCall({ kind: "pre_workout", delaySeconds: DELAY });
      keep([...rounds, { ringsAt: Date.now() + DELAY * 1000 }]);
    } catch (error) {
      setProblem(problemOf(error));
    }
    setBusy(null);
  };
  const restart = () => {
    keep([]);
    setArrived(null);
    setOpened(null);
  };

  const isWaiting = rounds.length > 0 && !rounds.at(-1)!.statuses;
  const isDone = rounds.length >= ROUNDS && !isWaiting;
  const r = words.report;
  const lines = (): ReportLine[] => [
    [r.device, deviceKind()],
    [r.installed, isInstalled() ? words.yes : words.no],
    [r.permission, allowed ?? r.unknown],
    ...rounds.map(({ statuses }, i): ReportLine => [`${r.ring} ${i + 1}, ${r.status}`, statuses?.join(", ") || r.noStatus]),
    [r.arrived, arrived === null ? r.unknown : `${arrived} / ${rounds.length}`],
    [r.opened, opened ? words[opened] : r.unknown],
  ];

  return (
    <>
      <Button tone="plain" busy={busy === "subscribe"} busyText={words.subscribing} onClick={() => void subscribe()}>{words.subscribe}</Button>
      <p role="status">{isWaiting ? words.waiting : isOn ? words.subscribed : ""}</p>
      <Button
        busy={busy === "ring"} busyText={words.asking} disabled={isWaiting || allowed !== "granted"}
        onClick={isDone ? restart : () => void ring()}
      >
        {isDone ? words.restart : `${words.ring} (${rounds.length + (isWaiting ? 0 : 1)} / ${ROUNDS})`}
      </Button>
      {problem && <ErrorNote error={problem} />}
      {rounds.length > 0 && !isWaiting && (
        <>
          <Card className={styles.stack}>
            <Stepper label={words.arrived} hint={words.arrivedHint} value={arrived} min={0} max={rounds.length} onChange={setArrived} />
            <ChipGroup
              label={words.opened}
              options={[{ value: "yes", label: words.yes }, { value: "no", label: words.no }]}
              value={opened}
              onChange={setOpened}
            />
          </Card>
          <Report name={r.name} lines={lines()} words={r} />
        </>
      )}
    </>
  );
}
