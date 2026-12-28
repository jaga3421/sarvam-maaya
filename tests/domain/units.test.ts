import { expect, it } from 'vitest';
import { cmOf, feetOf, kgOf, poundsOf } from '@/domain/units';

it('changes feet and pounds to what is stored', () => {
  expect(cmOf(5, 4)).toBe(162.6);
  expect(cmOf(6, 0)).toBe(182.9);
  expect(kgOf(141)).toBe(64);
  expect(kgOf(150)).toBe(68);
});

it('never says 12 inches', () => {
  expect(feetOf(182)).toEqual({ feet: 6, inches: 0 });
  expect(feetOf(162)).toEqual({ feet: 5, inches: 4 });
  expect(poundsOf(64)).toBe(141);
});

it('gives back what was typed, for every height and weight that we take', () => {
  for (let inches = 48; inches <= 90; inches++) {
    const typed = { feet: Math.floor(inches / 12), inches: inches % 12 };
    expect(feetOf(cmOf(typed.feet, typed.inches))).toEqual(typed);
  }
  for (let pounds = 67; pounds <= 551; pounds++) expect(poundsOf(kgOf(pounds))).toBe(pounds);
});
