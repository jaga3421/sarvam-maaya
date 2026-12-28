"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import type { DayTile } from "@/contracts/calls";
import type { DayMark } from "@/domain/progress";
import { addDays } from "@/domain/time";
import type { LocalDate } from "@/domain/types";
import { DaySheet } from "./DaySheet";
import { dayNumber, dayTitle, tileLabel, TYPE_NAMES } from "./kind-words";
import styles from "./StreakCard.module.css";

/** A different sign for each mark, so that nothing depends on colour. */
const SIGNS: Partial<Record<DayMark, string>> = { done: "M5 12.5l4.5 4.5L19 7", stopped: "M5 12.5l4.5 4.5L19 7", skipped: "M7 7l10 10M17 7L7 17", none: "M7 12h10" };

/** Seven days in a row, today last. `canTellYesterday`: the workout of yesterday can still be logged. */
export function DayStrip({ days, today, canTellYesterday = false }: { days: DayTile[]; today: LocalDate; canTellYesterday?: boolean }) {
  // The date and not the day, so that an open sheet shows what the server says now.
  const [date, setDate] = useState<LocalDate | null>(null);
  const [isOpen, setOpen] = useState(false);
  const chosen = days.find((day) => day.date === date);
  return (
    <>
      <ol className={styles.strip}>
        {days.map((day) => (
          <li key={day.date}>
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
              {day.type && (
                <span className={styles.type}>
                  <span>{TYPE_NAMES[day.type]}</span>
                  <span>{TYPE_NAMES[day.type].charAt(0)}</span>
                </span>
              )}
            </button>
          </li>
        ))}
      </ol>
      <Sheet open={isOpen && !!chosen} title={chosen ? dayTitle(chosen.date) : ""} onClose={() => setOpen(false)}>
        {chosen && <DaySheet day={chosen} today={today} canTell={canTellYesterday && chosen.date === addDays(today, -1)} />}
      </Sheet>
    </>
  );
}
