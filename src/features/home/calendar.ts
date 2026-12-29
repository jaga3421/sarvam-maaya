import type { DayTile } from "@/contracts/calls";
import { addDays } from "@/domain/time";
import type { LocalDate } from "@/domain/types";
import { sayDate } from "./words";

// Which days the card with the streak shows: seven in a row, or a month. `back` counts the steps into the past.

/** A day without a tile is one to come, or one before the first workout. */
export interface Cell { date: LocalDate; tile?: DayTile }
export interface Shown { title: string; cells: Cell[]; /** Whether there is something older to see. */ hasOlder: boolean }

const withoutYear = (date: LocalDate): string => sayDate(date).replace(/ \d{4}$/, "");
/** "16 to 22 December", or "28 November to 4 December". */
const spanOf = (from: LocalDate, to: LocalDate): string =>
  `${from.slice(0, 7) === to.slice(0, 7) ? Number(from.slice(-2)) : withoutYear(from)} to ${withoutYear(to)}`;
const range = (from: LocalDate, length: number): LocalDate[] => Array.from({ length }, (_, index) => addDays(from, index));

/** `days` are all that are known, oldest first and without a gap. The last one is today. */
export function weekShown(days: readonly DayTile[], back: number): Shown {
  const today = days.at(-1)!.date;
  const from = addDays(today, -6 - 7 * back);
  const cells = range(from, 7).map((date) => ({ date, tile: days.find((day) => day.date === date) }));
  return { title: back === 0 ? "Last 7 days" : spanOf(from, addDays(from, 6)), cells, hasOlder: days[0]!.date < from };
}

export function monthShown(days: readonly DayTile[], back: number): Shown {
  let first = `${days.at(-1)!.date.slice(0, 7)}-01`;
  for (let step = 0; step < back; step++) first = `${addDays(first, -1).slice(0, 7)}-01`;
  const cells = range(first, 31).filter((date) => date.startsWith(first.slice(0, 7))).map((date) => ({ date, tile: days.find((day) => day.date === date) }));
  return { title: sayDate(first).replace(/^\d+ /, ""), cells, hasOlder: days[0]!.date < first };
}

