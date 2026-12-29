import type { StepperValue } from "@/components/ui/Stepper";
import type { MeasurementsDraft, Read } from "@/contracts/documents";
import { EXTRA_FIELDS, type ExtraField } from "@/domain/library/sizes";
import type { LocalDate } from "@/domain/types";
import { cmOf, feetOf, poundsOf } from "@/domain/units";

// The numbers of the body on a form, when a photo can fill them in too. What somebody typed is never replaced without
// a tap. The saved numbers that the form in Settings starts with do not count as typed.

export const SPOKEN = ["heightCm", "weightKg", "waistCm"] as const;
export const NUMBERS: ("heightCm" | "weightKg" | ExtraField)[] = ["heightCm", "weightKg", ...EXTRA_FIELDS];
export type BodyField = (typeof NUMBERS)[number] | "measuredOn";
type Value = StepperValue;

export interface Body extends Record<ExtraField, Value> {
  heightCm: Value; weightKg: Value;
  /** The day of the numbers. Null means today, and that the form does not ask. Empty means that it has to be chosen. */
  measuredOn: LocalDate | "" | null;
  typed: BodyField[];
  /** What the photo says, for the marks beside the fields. */
  fromPhoto: Partial<Record<BodyField, Read<number | LocalDate>>>;
}

export const NOT_READ: Pick<Body, "measuredOn" | "typed" | "fromPhoto"> = { measuredOn: null, typed: [], fromPhoto: {} };

/** None of the optional numbers is there. */
export const NO_EXTRAS = Object.fromEntries(EXTRA_FIELDS.map((field) => [field, null])) as Record<ExtraField, null>;

const without = ({ fromPhoto }: Body, field: BodyField): Body["fromPhoto"] =>
  Object.fromEntries(Object.entries(fromPhoto).filter(([name]) => name !== field));

/** Somebody changed a field. What the photo said about it no longer matters. */
export const typeIn = (body: Body, field: BodyField, value: Value): Partial<Body> =>
  ({ [field]: value, typed: [...body.typed.filter((name) => name !== field), field], fromPhoto: without(body, field) });

/** Fills in what a photo says, except where somebody typed. */
export function fillIn(body: Body, read: MeasurementsDraft, today: LocalDate): Partial<Body> {
  const said: Body["fromPhoto"] = Object.fromEntries(NUMBERS.flatMap((field) => (read[field] ? [[field, read[field]]] : [])));
  const fromPhoto = { ...without(body, "measuredOn"), ...said, ...(read.date && { measuredOn: read.date }) };
  const isFree = (field: BodyField) => !body.typed.includes(field);
  return {
    fromPhoto,
    ...Object.fromEntries(Object.entries(said).filter(([field]) => isFree(field as BodyField)).map(([field, { value }]) => [field, value])),
    // A date that is there but could not be read is asked for. Without one it is today.
    ...(isFree("measuredOn") && { measuredOn: read.date?.value ?? (read.unused.includes("date") ? "" : today) }),
  };
}

/** The tap on "Use it". */
export function takeFromPhoto(body: Body, field: BodyField): Partial<Body> {
  const said = body.fromPhoto[field];
  return said ? { [field]: said.value, typed: body.typed.filter((name) => name !== field) } : {};
}

/** The mark beside a field, or what the photo says instead of the typed value, or neither. */
export function noteOf(body: Body, field: BodyField): { mark: string } | { instead: number | LocalDate } | null {
  const said = body.fromPhoto[field];
  if (!said) return null;
  if (body.typed.includes(field)) return said.value === body[field] ? null : { instead: said.value };
  return { mark: said.check ? "From your photo. Is this right?" : "From your photo" };
}

export function sayHeight(cm: number, unit: "cm" | "ft" = "cm"): string {
  const { feet, inches } = feetOf(cm);
  return unit === "cm" ? `${cm} cm` : `${feet} ft ${inches} in`;
}
export const sayWeight = (kg: number, unit: "kg" | "lb" = "kg"): string => (unit === "kg" ? `${kg} kg` : `${poundsOf(kg)} lb`);

/** The two boxes for a height. What cannot be read stays in them, as in the other fields. */
export interface InFeet { feet: string; inches: string }
export function inFeet(height: Value): InFeet {
  if (height === null) return { feet: "", inches: "" };
  if (typeof height === "number") {
    const { feet, inches } = feetOf(height);
    return { feet: String(feet), inches: String(inches) };
  }
  const [, feet, inches] = /^(.*) ft (.*) in$/s.exec(height) ?? [];
  return { feet: feet ?? height, inches: inches ?? "" };
}
/** Without inches it is a height in whole feet. */
export function heightOf({ feet, inches }: InFeet): Value {
  const [foot, inch] = [feet.trim(), inches.trim()];
  if (!foot && !inch) return null;
  return /^\d{1,2}$/.test(foot) && /^(?:\d|1[01])?$/.test(inch) ? cmOf(Number(foot), Number(inch)) : `${feet} ft ${inches} in`;
}
