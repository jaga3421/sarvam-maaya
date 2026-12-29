"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import type { DayMark } from "@/domain/progress";
import { addDays, weekday } from "@/domain/time";
import type { LocalDate } from "@/domain/types";
import type { Cell } from "./calendar";
import { DaySheet } from "./DaySheet";
import { dayNumber, dayTitle, tileLabel, TYPE_WORDS } from "./kind-words";
import styles from "./StreakCard.module.css";

/** A different sign for each mark, so that nothing depends on colour. */
const SIGNS: Partial<Record<DayMark, string>> = { done: "M5 12.5l4.5 4.5L19 7", stopped: "M5 12.5l4.5 4.5L19 7", skipped: "M7 7l10 10M17 7L7 17", none: "M7 12h10" };

const WEEK = ["M", "T", "W", "T", "F", "S", "S"];

/** Seven days in a row, or a month from Monday to Sunday. `canTellYesterday`: the workout of yesterday can still be logged. */
export function DayStrip({ cells, today, isMonth = false, canTellYesterday = false }: { cells: Cell[]; today: LocalDate; isMonth?: boolean; canTellYesterday?: boolean }) {
  // The date and not the day, so that an open sheet shows what the server says now.
  const [date, setDate] = useState<LocalDate | null>(null);
  const [isOpen, setOpen] = useState(false);
  const chosen = cells.find((cell) => cell.date === date)?.tile;
  return (
    <>
      {isMonth && <div className={styles.names} aria-hidden="true">{WEEK.map((name, index) => <span key={index}>{name}</span>)}</div>}
      <ol className={styles.strip} data-month={isMonth || undefined}>
        {cells.map(({ date: on, tile: day }, index) => (
          <li key={on} data-from={isMonth && index === 0 ? weekday(on) : undefined}>
            {!day ? <span className={styles.blank}>{dayNumber(on)}</span> : (
            <button
              type="button"
              className={styles.tile}
              data-mark={day.mark}
              aria-label={tileLabel(day, today)}
              aria-current={day.date === today ? "date" : undefined}
              aria-haspopup="dialog"
              onClick={() => {
                setDate(day.date);
                setOpen(true);
              }}
            >
              <span className={styles.sign}>
                {SIGNS[day.mark] ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d={SIGNS[day.mark]} /></svg>
                  : day.mark === "rest" ? "REST" : day.mark === "planned" && day.date !== today && "?"}
              </span>
              <span className={styles.number}>{dayNumber(day.date)}</span>
              {day.type && !isMonth && <span className={styles.type}>{TYPE_WORDS[day.type]}</span>}
            </button>
            )}
          </li>
        ))}
      </ol>
      <Sheet open={isOpen && !!chosen} title={chosen ? dayTitle(chosen.date) : ""} onClose={() => setOpen(false)}>
        {chosen && <DaySheet day={chosen} today={today} canTell={canTellYesterday && chosen.date === addDays(today, -1)} />}
      </Sheet>
    </>
  );
}
