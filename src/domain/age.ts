import type { LocalDate } from './types';

export const ADULT_AGE = 18;
const FIRST_BIRTHDAY = '1900-01-01';

/** Whole years on that day. Somebody born on 29 February has the birthday on 1 March in other years. */
export function ageOn(bornOn: LocalDate, today: LocalDate): number {
  const years = Number(today.slice(0, 4)) - Number(bornOn.slice(0, 4));
  return today.slice(5) >= bornOn.slice(5) ? years : years - 1;
}

export const isAdult = (bornOn: LocalDate, today: LocalDate): boolean => ageOn(bornOn, today) >= ADULT_AGE;

/** Whether the calendar has this day: a wrong one, such as 30 February, comes back as another or as none. */
function isRealDay(text: string): boolean {
  const day = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === text;
}

/** A real day from 1900-01-01 up to today. */
export const isBirthday = (text: string, today: LocalDate): text is LocalDate =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && text >= FIRST_BIRTHDAY && text <= today && isRealDay(text);
