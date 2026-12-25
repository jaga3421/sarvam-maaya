import { describe, expect, it } from 'vitest';
import { addDays, addHours, addMinutes, addSeconds, epochDay, localDate, localTime, roundUp, sayNow, sayPastDay, sayWhen, toInstant, weekday, weekStart } from '@/domain/time';

const NOW = '2026-12-26T02:35:00.000Z';   // Saturday, 8:05 AM in India
const IST = 'Asia/Kolkata';
const NEW_YORK = 'America/New_York';

describe('localDate', () => {
  it('is the calendar date in the zone', () => {
    expect(localDate(NOW, IST)).toBe('2026-12-26');
    expect(localDate(NOW, NEW_YORK)).toBe('2026-12-25');
  });
  it('changes at local midnight', () => {
    expect(localDate('2026-12-26T18:29:59.999Z', IST)).toBe('2026-12-26');
    expect(localDate('2026-12-26T18:30:00.000Z', IST)).toBe('2026-12-27');
  });
});

describe('toInstant', () => {
  it('turns a clock time into a moment, written as toISOString does', () => {
    const at = toInstant('2026-12-26', '16:00', IST);
    expect(at).toBe('2026-12-26T10:30:00.000Z');
    expect(new Date(at).toISOString()).toBe(at);
  });
  it('moves a time skipped by summer time forward', () => {
    expect(toInstant('2027-03-14', '02:30', NEW_YORK)).toBe('2027-03-14T07:30:00.000Z');
  });
  it('takes the first of a repeated time', () => {
    expect(toInstant('2026-11-01', '01:30', NEW_YORK)).toBe('2026-11-01T05:30:00.000Z');
  });
});

describe('calendar', () => {
  it('weekday', () => {
    expect(weekday('2026-12-26')).toBe(6);
    expect(weekday('2026-12-27')).toBe(7);
    expect(weekday('2026-12-28')).toBe(1);
  });
  it('weekStart is that Monday', () => {
    expect(weekStart('2026-12-26')).toBe('2026-12-21');
    expect(weekStart('2026-12-21')).toBe('2026-12-21');
    expect(weekStart('2026-12-27')).toBe('2026-12-21');
    expect(weekStart('2027-01-01')).toBe('2026-12-28');
  });
  it('epochDay', () => {
    expect(epochDay('1970-01-01')).toBe(0);
    expect(epochDay('2026-12-26')).toBe(20813);
  });
});

describe('adding', () => {
  it('addDays crosses months, years and leap days', () => {
    expect(addDays('2026-12-26', 6)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });
  it('addMinutes goes both ways and keeps the written form', () => {
    expect(addMinutes(NOW, 60)).toBe('2026-12-26T03:35:00.000Z');
    expect(addSeconds(NOW, 90)).toBe('2026-12-26T02:36:30.000Z');
    expect(addMinutes(NOW, -180)).toBe('2026-12-25T23:35:00.000Z');
  });
});

describe('clock times', () => {
  it('localTime reads the clock in the zone', () => {
    expect(localTime(NOW, IST)).toBe('08:05');
    expect(localTime(NOW, NEW_YORK)).toBe('21:35');
  });
  it('addHours goes round at midnight', () => {
    expect(addHours('04:00', 12)).toBe('16:00');
    expect(addHours('19:30', 12)).toBe('07:30');
  });
  it('roundUp goes to the next mark, and stays on one', () => {
    expect(roundUp('2026-12-26T02:37:20.000Z', 5)).toBe('2026-12-26T02:40:00.000Z');
    expect(roundUp('2026-12-26T02:35:00.001Z', 5)).toBe('2026-12-26T02:40:00.000Z');
    expect(roundUp(NOW, 5)).toBe(NOW);
  });
});

describe('sayWhen', () => {
  const say = (date: string, time: string) => sayWhen(toInstant(date, time, IST), NOW, IST);
  it('names today, tomorrow, then the date', () => {
    expect(say('2026-12-26', '16:00')).toBe('today at 4:00 PM');
    expect(say('2026-12-27', '07:00')).toBe('tomorrow at 7:00 AM');
    expect(say('2026-12-29', '19:00')).toBe('Tuesday 29 December at 7:00 PM');
  });
  it('writes midnight and noon as 12', () => {
    expect(say('2026-12-27', '00:05')).toBe('tomorrow at 12:05 AM');
    expect(say('2026-12-26', '12:00')).toBe('today at 12:00 PM');
  });
  it('follows the calendar of the zone just after midnight', () => {
    const now = toInstant('2026-12-27', '01:00', IST);
    expect(sayWhen(toInstant('2026-12-27', '07:00', IST), now, IST)).toBe('today at 7:00 AM');
    expect(sayWhen(toInstant('2026-12-28', '07:00', IST), now, IST)).toBe('tomorrow at 7:00 AM');
  });
});

it('sayNow and sayPastDay', () => {
  expect(sayNow(NOW, IST)).toBe('Saturday 26 December, 8:05 AM');
  const say = (date: string) => sayPastDay(date, '2026-12-26');
  expect(['2026-12-26', '2026-12-25', '2026-12-24', '2026-12-20', '2026-12-19'].map(say)).toEqual(
    ['Today', 'Yesterday', 'Thursday', 'Sunday', 'Saturday 19 December']);
});
