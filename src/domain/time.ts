import { Temporal } from 'temporal-polyfill';
import type { Instant, LocalDate, LocalTime, Weekday } from './types';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

function zoned(at: Instant, tz: string): Temporal.ZonedDateTime {
  return Temporal.Instant.from(at).toZonedDateTimeISO(tz);
}

/** The calendar date in that zone. */
export function localDate(now: Instant, tz: string): LocalDate {
  return zoned(now, tz).toPlainDate().toString();
}

/** A clock time to a moment. A time skipped by summer time moves forward; a repeated one is the first. */
export function toInstant(date: LocalDate, time: LocalTime, tz: string): Instant {
  return Temporal.PlainDate.from(date)
    .toPlainDateTime(Temporal.PlainTime.from(time))
    .toZonedDateTime(tz, { disambiguation: 'compatible' })
    .toInstant()
    .toString({ fractionalSecondDigits: 3 });
}

/** Monday is 1, Sunday is 7. */
export function weekday(date: LocalDate): Weekday {
  return Temporal.PlainDate.from(date).dayOfWeek as Weekday;
}

/** The Monday of that date's week. */
export function weekStart(date: LocalDate): LocalDate {
  const day = Temporal.PlainDate.from(date);
  return day.subtract({ days: day.dayOfWeek - 1 }).toString();
}

/** Days since 1970-01-01. */
export function epochDay(date: LocalDate): number {
  return Temporal.PlainDate.from('1970-01-01').until(date, { largestUnit: 'day' }).days;
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return Temporal.PlainDate.from(date).add({ days }).toString();
}

/** Real elapsed minutes, so summer time does not matter. May be negative. */
export function addMinutes(at: Instant, minutes: number): Instant {
  return Temporal.Instant.from(at).add({ minutes }).toString({ fractionalSecondDigits: 3 });
}

/** From one moment to the other, in whole minutes. Negative when `to` is earlier. */
export const minutesBetween = (from: Instant, to: Instant): number =>
  Math.round(Temporal.Instant.from(from).until(Temporal.Instant.from(to)).total('minutes'));

export function addSeconds(at: Instant, seconds: number): Instant {
  return Temporal.Instant.from(at).add({ seconds }).toString({ fractionalSecondDigits: 3 });
}

/** The clock time in that zone. */
export function localTime(at: Instant, tz: string): LocalTime {
  return zoned(at, tz).toPlainTime().toString({ smallestUnit: 'minute' });
}

/** Late enough to speak about tonight. */
export function isEvening(at: Instant, tz: string): boolean {
  const { hour } = zoned(at, tz);
  return hour >= 16 || hour < 4;
}

/** Moves a clock time, going round at midnight. */
export function addHours(time: LocalTime, hours: number): LocalTime {
  return Temporal.PlainTime.from(time).add({ hours }).toString({ smallestUnit: 'minute' });
}

/** Up to the next mark, such as every 5 minutes. A moment on a mark stays. */
export function roundUp(at: Instant, everyMinutes: number): Instant {
  return Temporal.Instant.from(at)
    .round({ smallestUnit: 'minute', roundingIncrement: everyMinutes, roundingMode: 'ceil' })
    .toString({ fractionalSecondDigits: 3 });
}

const dayAndMonth = (day: Temporal.PlainDate | Temporal.ZonedDateTime): string =>
  `${DAYS[day.dayOfWeek - 1]} ${day.day} ${MONTHS[day.month - 1]}`;

const clock = ({ hour, minute }: Temporal.ZonedDateTime): string =>
  `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;

/** "today at 4:00 PM", "tomorrow at 7:00 AM", else "Tuesday 29 December at 7:00 PM". */
export function sayWhen(startAt: Instant, now: Instant, tz: string): string {
  const start = zoned(startAt, tz);
  const daysAhead = epochDay(localDate(startAt, tz)) - epochDay(localDate(now, tz));
  const day = daysAhead === 0 ? 'today' : daysAhead === 1 ? 'tomorrow' : dayAndMonth(start);
  return `${day} at ${clock(start)}`;
}

/** "7:00 PM". */
export const sayClock = (at: Instant, tz: string): string => clock(zoned(at, tz));

/** "Saturday 26 December, 8:05 AM". */
export function sayNow(now: Instant, tz: string): string {
  const here = zoned(now, tz);
  return `${dayAndMonth(here)}, ${clock(here)}`;
}

/** A day up to today: "Today", "Yesterday", "Thursday" within the last week, else "Saturday 12 December". */
export function sayPastDay(date: LocalDate, today: LocalDate): string {
  const daysAgo = epochDay(today) - epochDay(date);
  if (daysAgo === 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return daysAgo > 1 && daysAgo < 7 ? DAYS[weekday(date) - 1] : dayAndMonth(Temporal.PlainDate.from(date));
}
