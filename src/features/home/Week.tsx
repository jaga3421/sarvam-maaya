import type { HomeView } from "@/contracts/calls";
import type { DayMark } from "@/domain/progress";
import styles from "./home.module.css";
import { dayOf, MARK_NAMES, weekdayOf } from "./words";

/** A different shape for each mark, so that nothing depends on colour. */
const SHAPES: Partial<Record<DayMark, string>> = {
  done: "M6 12.5l4 4L18 8",
  stopped: "M6 12.5l4 4L18 8",
  skipped: "M7 12h10",
  rest: "M16.5 14.5A6 6 0 0 1 9.5 7.5a6 6 0 1 0 7 7z",
};

export function Week({ home }: { home: HomeView }) {
  const { week, streak, serverNow, timeZone } = home;
  const today = dayOf(serverNow, timeZone);
  return (
    <section className={styles.week}>
      <h2>This week</h2>
      <div className={styles.numbers}>
        <p className={styles.streak}>
          {streak.current > 0 ? (
            <>
              <strong>{streak.current}</strong> <span>in a row</span>
            </>
          ) : (
            "Your next workout starts a new streak."
          )}
        </p>
        <div>
          <p>
            <b>{week.done}</b> of {week.goal} workouts
          </p>
          {streak.best > streak.current && <p>Best: {streak.best}</p>}
        </div>
      </div>
      <ol className={styles.marks}>
        {week.days.map(({ date, mark }, i) => (
          <li key={date} aria-current={date === today ? "date" : undefined}>
            <span aria-hidden="true">{weekdayOf(date).charAt(0)}</span>
            <svg viewBox="0 0 24 24" className={styles[mark]} style={{ animationDelay: `${i * 60}ms` }} aria-hidden="true">
              {SHAPES[mark] && <path d={SHAPES[mark]} />}
            </svg>
            <span className={styles.unseen}>
              {weekdayOf(date)}: {MARK_NAMES[mark]}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
