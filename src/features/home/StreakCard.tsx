"use client";

import Link from "next/link";
import { useState } from "react";
import type { HomeView } from "@/contracts/calls";
import { monthShown, weekShown } from "./calendar";
import { DayStrip } from "./DayStrip";
import { kindWords, logAddress } from "./kind-words";
import styles from "./StreakCard.module.css";

/** `canLog` is false while something hurts and the server may not know it yet. */
export function StreakCard({ home, canLog = true }: { home: HomeView; canLog?: boolean }) {
  const { streak: { current, best }, days, past = [], plan, toConfirm } = home;
  const [isMonth, setMonth] = useState(false);
  /** Steps into the past: weeks, or months. */
  const [back, setBack] = useState(0);
  const { title, cells, hasOlder } = (isMonth ? monthShown : weekShown)([...past, ...days], back);
  const show = (month: boolean) => {
    setMonth(month);
    setBack(0);
  };
  const unit = isMonth ? "month" : "week";
  const address = canLog ? logAddress(home) : null;
  return (
    <section className={styles.card} data-tour="streak">
      <div className={styles.head}>
        <svg viewBox="0 0 48 60" className={styles.flame} data-lit={current > 0} aria-hidden="true">
          <path d="M25 2c3 11 19 18 19 35a20 20 0 0 1-40 2c0-9 5-14 8-20 2 5 3 7 6 9 4-7 8-15 7-26z" />
          <path d="M25 32c2 6 8 8 8 15a9 9 0 0 1-18 0c0-5 3-7 4-10 2 2 3 3 4 3 1-2 2-5 2-8z" />
        </svg>
        <h2 className={styles.count}>
          <strong>{current}</strong> <span>{current === 1 ? "workout" : "workouts"} in a row</span>
        </h2>
        <div className={styles.words}>
          <p>{kindWords(current, days)}</p>
          {best > current && <p className={styles.best}>Best: {best}</p>}
        </div>
      </div>
      <div className={styles.look}>
        <div className={styles.switch} role="group" aria-label="Show">
          <button type="button" aria-pressed={!isMonth} onClick={() => show(false)}>Week</button>
          <button type="button" aria-pressed={isMonth} onClick={() => show(true)}>Month</button>
        </div>
        <div className={styles.turn}>
          <button type="button" aria-label={`Earlier ${unit}`} aria-disabled={!hasOlder || undefined} onClick={() => hasOlder && setBack(back + 1)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          </button>
          <p aria-live="polite">{title}</p>
          <button type="button" aria-label={`Later ${unit}`} aria-disabled={back === 0 || undefined} onClick={() => back > 0 && setBack(back - 1)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
          </button>
        </div>
      </div>
      <DayStrip cells={cells} today={plan.today.date} isMonth={isMonth} canTellYesterday={canLog && !!toConfirm} />
      <div className={styles.foot}>
        <p>Tap a day to see what you did.</p>
        {address && <Link href={address} className={styles.log}>Log workout</Link>}
      </div>
    </section>
  );
}
