// Numbers are always stored in cm and kg. These are for showing and reading them in other units.

export const CM_PER_INCH = 2.54;
const KG_PER_POUND = 0.45359237;
const INCHES_PER_FOOT = 12;

const oneDecimal = (value: number): number => Math.round(value * 10) / 10;

export const cmOf = (feet: number, inches: number): number => oneDecimal((feet * INCHES_PER_FOOT + inches) * CM_PER_INCH);

/** In whole inches. 12 inches become one more foot. */
export function feetOf(cm: number): { feet: number; inches: number } {
  const inches = Math.round(cm / CM_PER_INCH);
  return { feet: Math.floor(inches / INCHES_PER_FOOT), inches: inches % INCHES_PER_FOOT };
}

export const kgOf = (pounds: number): number => oneDecimal(pounds * KG_PER_POUND);
/** In whole pounds. */
export const poundsOf = (kg: number): number => Math.round(kg / KG_PER_POUND);
