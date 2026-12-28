import Link from "next/link";
import type { HomeView } from "@/contracts/calls";
import { DayStrip } from "./DayStrip";
import { kindWords, logAddress } from "./kind-words";
import styles from "./StreakCard.module.css";

/** `canLog` is false while something hurts and the server may not know it yet. */
export function StreakCard({ home, canLog = true }: { home: HomeView; canLog?: boolean }) {
  const { streak: { current, best }, days, plan, toConfirm } = home;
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
      <DayStrip days={days} today={plan.today.date} canTellYesterday={canLog && !!toConfirm} />
      <div className={styles.foot}>
        <p>Tap a day to see what you did.</p>
        {address && <Link href={address} className={styles.log}>Log workout</Link>}
      </div>
    </section>
  );
}
