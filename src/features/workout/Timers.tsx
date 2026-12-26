"use client";

import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { holdAt } from "./progress";
import { playTone } from "./tone";
import styles from "./workout.module.css";

const TICK_MS = 100;

/** The time now, again and again. The clock counts, not the ticks, so a slow page is not wrong. */
function useNow(onTick: (now: number) => void): number {
  const [now, setNow] = useState(() => Date.now());
  const tick = useEffectEvent(() => {
    const next = Date.now();
    setNow(next);
    onTick(next);
  });
  useEffect(() => {
    const timer = setInterval(() => tick(), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** One number over the whole screen. The colour tells the phase from far away. */
function BigNumber({ phase, title, number, top, children }: { phase: "ready" | "hold" | "rest"; title: string; top: ReactNode; number: number; children: ReactNode }) {
  return (
    <main className={`${styles.view} ${styles[phase]}`}>
      {top}
      <div className={styles.time}>
        <FocusHeading key={phase}>{title}</FocusHeading>
        <p className={styles.number} role="timer" data-long={number > 99 || undefined}>{number}</p>
      </div>
      {children}
    </main>
  );
}

interface HoldProps { top: ReactNode; name: string; seconds: number; startedAt: number; onOver: (held: number) => void; actions: (held: number) => ReactNode }

export function Hold({ top, name, seconds, startedAt, onOver, actions }: HoldProps) {
  // What was announced. On a slow phone the clock ticks again before this view is gone, and one hold must count once.
  const told = useRef<"go" | "over" | null>(null);
  const now = useNow((at) => {
    const { phase, held } = holdAt(startedAt, at, seconds);
    if (phase === "over" && told.current !== "over") {
      told.current = "over";
      playTone("over");
      onOver(held);
    } else if (phase === "hold" && told.current === null) {
      told.current = "go";
      playTone("go");
    }
  });
  const { phase, left, held } = holdAt(startedAt, now, seconds);
  return (
    <BigNumber phase={phase === "ready" ? "ready" : "hold"} title={phase === "ready" ? "Get ready" : `Hold ${name}`} number={left} top={top}>
      {actions(held)}
    </BigNumber>
  );
}

/** Longer ago than this, the page was asleep or away, and a tone would only surprise. */
const LATE_MS = 2_000;

export function Rest({ top, until, next, onOver, children }: { top: ReactNode; until: number; next: string; onOver: () => void; children: ReactNode }) {
  const now = useNow((at) => {
    if (at < until) return;
    if (at < until + LATE_MS) playTone("over");
    onOver();
  });
  return (
    <BigNumber top={top} phase="rest" title="Rest" number={Math.max(0, Math.ceil((until - now) / 1000))}>
      <p className={styles.next}>Next: {next}</p>
      {children}
    </BigNumber>
  );
}
