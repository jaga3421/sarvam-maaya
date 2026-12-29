import { type ReactNode, useContext, useId, useLayoutEffect, useRef, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { ChipGroup } from "@/components/ui/ChipGroup";
import { Field } from "@/components/ui/Field";
import { Stepper } from "@/components/ui/Stepper";
import { cmFrom, EXTRA_FIELDS, inchesOf, SIZES, TESTS } from "@/domain/library/sizes";
import { localDate } from "@/domain/time";
import type { LocalDate } from "@/domain/types";
import { kgOf, poundsOf } from "@/domain/units";
import { FromPhoto } from "../documents/FromPhoto";
import { sayDate } from "../home/words";
import { HasAccount } from "../useApi";
import { type BodyField, fillIn, heightOf, type InFeet, inFeet, noteOf, sayHeight, sayWeight, takeFromPhoto, typeIn } from "./body";
import type { Draft, Problems } from "./draft";
import styles from "./onboarding.module.css";

interface Props {
  draft: Draft;
  problems: Problems;
  change: (changes: Partial<Draft>) => void;
}

const HEIGHT_UNITS = [{ value: "cm", label: "cm" }, { value: "ft", label: "ft + in" }] as const;
const SIZE_UNITS = [{ value: "cm", label: "cm" }, { value: "in", label: "inches" }] as const;
const WEIGHT_UNITS = [{ value: "kg", label: "kg" }, { value: "lb", label: "lb" }] as const;

/** Typed, spoken, or read from a photo. The same form is in the setup and in Settings. */
export function YourBody({ draft, problems, change }: Props) {
  const form = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLDetailsElement>(null);
  const hasAccount = useContext(HasAccount);
  const { heightCm, weightKg, units } = draft;
  const today = () => localDate(new Date().toISOString(), draft.timeZone);
  const type = (field: BodyField, value: Draft[BodyField]) => change(typeIn(draft, field, value));

  // Nothing that was filled in or is wrong stays hidden. Closing it again is up to the person.
  const [hasExtras, hasDay] = [EXTRA_FIELDS.some((field) => draft[field] !== null), draft.measuredOn !== null];
  useLayoutEffect(() => {
    if (more.current && (hasExtras || hasDay || problems.measuredOn || EXTRA_FIELDS.some((field) => problems[field]))) more.current.open = true;
  }, [hasExtras, hasDay, problems]);
  const isInches = units.size === "in";
  const sizeUnit = isInches ? "inches" : "cm";

  const markOf = (field: BodyField) => {
    const note = noteOf(draft, field);
    return note && "mark" in note ? <em className={styles.read}>{note.mark}</em> : undefined;
  };
  const insteadOf = (field: BodyField, say: (value: number | LocalDate) => string) => {
    const note = noteOf(draft, field);
    if (!note || !("instead" in note)) return null;
    const said = say(note.instead);
    return (
      <div className={styles.instead}>
        <p>Your photo says {said}.</p>
        <Button tone="quiet" aria-label={`Use it: ${said}`} onClick={() => {
          change(takeFromPhoto(draft, field));
          form.current?.focus({ preventScroll: true });   // this button goes away
        }}>Use it</Button>
      </div>
    );
  };

  return (
    <>
      {!hasAccount && <Banner>You are a guest here, so use sample numbers, not your real health details.</Banner>}
      <FromPhoto kind="measurements" onDraft={(read) => read.kind === "measurements"
        && change({ ...fillIn(draft, read, today()), ...(read.isInInches && { units: { ...units, size: "in" as const } }) })} />
      <div ref={form} tabIndex={-1} role="group" aria-label="Your numbers" className={styles.numbers}>
        <p className={styles.part}>Basic</p>
        <div data-voice="heightCm">
          <div className={styles.measure}>
            {units.height === "cm" ? (
              <Stepper label="Height, in cm" hint={markOf("heightCm")} value={heightCm} min={120} max={230} decimals error={problems.heightCm}
                onChange={(value) => type("heightCm", value)} />
            ) : (
              <Feet height={heightCm} hint={markOf("heightCm")} error={problems.heightCm} onChange={(value) => type("heightCm", value)} />
            )}
            <div className={styles.unit} data-voice="units">
              <ChipGroup label="Unit for height" options={HEIGHT_UNITS} value={units.height} onChange={(height) => change({ units: { ...units, height } })} />
            </div>
          </div>
          {insteadOf("heightCm", (value) => sayHeight(Number(value), units.height))}
        </div>
        <div data-voice="weightKg">
          <div className={styles.measure}>
            {units.weight === "kg" ? (
              <Stepper key="kg" label="Weight, in kg" hint={markOf("weightKg")} value={weightKg} min={30} max={250} decimals error={problems.weightKg}
                onChange={(value) => type("weightKg", value)} />
            ) : (
              <Stepper key="lb" label="Weight, in lb" hint={markOf("weightKg")} value={typeof weightKg === "number" ? poundsOf(weightKg) : weightKg} min={67} max={551}
                error={problems.weightKg} onChange={(value) => type("weightKg", typeof value === "number" ? kgOf(value) : value)} />
            )}
            <div className={styles.unit} data-voice="units">
              <ChipGroup label="Unit for weight" options={WEIGHT_UNITS} value={units.weight} onChange={(weight) => change({ units: { ...units, weight } })} />
            </div>
          </div>
          {insteadOf("weightKg", (value) => sayWeight(Number(value), units.weight))}
        </div>
        <details ref={more} className={styles.more}>
          <summary>More measurements (optional)</summary>
          <div className={styles.numbers}>
            <ChipGroup label="Unit for these sizes" options={SIZE_UNITS} value={units.size ?? "cm"} onChange={(size) => change({ units: { ...units, size } })} />
            {SIZES.map(({ field, name, range: [least, most] }) => {
              const value = draft[field];
              return (
                <div key={field} data-voice={field}>
                  <Stepper key={sizeUnit} label={`${name}, in ${sizeUnit} (optional)`} hint={markOf(field)} decimals error={problems[field]}
                    value={isInches && typeof value === "number" ? inchesOf(value) : value} min={isInches ? inchesOf(least) : least} max={isInches ? inchesOf(most) : most}
                    onChange={(next) => type(field, isInches && typeof next === "number" ? cmFrom(next) : next)} />
                  {insteadOf(field, (said) => (isInches ? `${inchesOf(Number(said))} inches` : `${said} cm`))}
                </div>
              );
            })}
            <p className={styles.part}>Fitness test</p>
            {TESTS.map(({ field, name, range: [least, most] }) => (
              <div key={field}>
                <Stepper label={`${name} (optional)`} hint={markOf(field)} value={draft[field]} min={least} max={most} error={problems[field]} onChange={(value) => type(field, value)} />
                {insteadOf(field, String)}
              </div>
            ))}
            <div>
              <Field type="date" label="Measured on" hint={markOf("measuredOn")} max={today()} value={draft.measuredOn ?? today()} error={problems.measuredOn}
                onChange={(event) => type("measuredOn", event.target.value)} />
              {insteadOf("measuredOn", (value) => sayDate(String(value)))}
            </div>
          </div>
        </details>
      </div>
      <p className={styles.soft}>We use this only to choose safer moves.</p>
    </>
  );
}

function Feet({ height, hint, error, onChange }: { height: Draft["heightCm"]; hint: ReactNode; error: string | undefined; onChange: (height: Draft["heightCm"]) => void }) {
  // What is being typed, so that an empty box for the inches does not turn into a 0 at once.
  const [typed, setTyped] = useState<InFeet & { height: Draft["heightCm"] } | null>(null);
  const id = useId();
  const { feet, inches } = typed && typed.height === height ? typed : inFeet(height);
  const type = (next: Partial<InFeet>) => {
    const boxes = { feet, inches, ...next };
    setTyped({ ...boxes, height: heightOf(boxes) });
    onChange(heightOf(boxes));
  };
  return (
    <div className={styles.feet} role="group" aria-label="Height" aria-describedby={hint ? id : undefined}>
      <p aria-hidden="true">Height</p>
      {hint && <p id={id}>{hint}</p>}
      <Field label="Feet" error={error} inputMode="numeric" autoComplete="off" value={feet} onChange={(event) => type({ feet: event.target.value })} />
      <Field label="Inches" inputMode="numeric" autoComplete="off" value={inches} onChange={(event) => type({ inches: event.target.value })} />
    </div>
  );
}
