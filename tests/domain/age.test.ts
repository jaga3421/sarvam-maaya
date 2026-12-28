import { expect, it } from 'vitest';
import { ageOn, isAdult, isBirthday } from '@/domain/age';

it.each([
  ['2008-12-28', '2026-12-28', 18], ['2008-12-29', '2026-12-28', 17], ['2008-12-27', '2026-12-28', 18],
  ['2008-02-29', '2026-02-28', 17], ['2008-02-29', '2026-03-01', 18], ['2008-02-29', '2028-02-29', 20], ['2026-12-28', '2026-12-28', 0],
])('born on %s, on %s: %i', (bornOn, today, age) => {
  expect(ageOn(bornOn, today)).toBe(age);
  expect(isAdult(bornOn, today)).toBe(age >= 18);
});

it('knows a date of birth from a day that cannot be one', () => {
  for (const day of ['1900-01-01', '2000-02-29', '2026-12-28']) expect(isBirthday(day, '2026-12-28')).toBe(true);
  for (const day of ['1899-12-31', '2026-12-29', '2001-02-29', '2000-13-01', '2000-1-1', '20000101', '']) expect(isBirthday(day, '2026-12-28')).toBe(false);
});
