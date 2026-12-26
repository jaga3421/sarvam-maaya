import { useContext, useRef } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Stepper } from "@/components/ui/Stepper";
import { localDate } from "@/domain/time";
import type { LocalDate } from "@/domain/types";
import { FromPhoto } from "../documents/FromPhoto";
import { sayDate } from "../home/words";
import { HasAccount } from "../useApi";
import { type BodyField, fillIn, noteOf, takeFromPhoto, typeIn } from "./body";
import type { Draft, Problems } from "./draft";
import styles from "./onboarding.module.css";

interface Props {
  draft: Draft;
  problems: Problems;
  change: (changes: Partial<Draft>) => void;
}

const FIELDS = [
  { field: "heightCm", label: "Height, in cm", unit: "cm", min: 120, max: 230 },
  { field: "weightKg", label: "Weight, in kg", unit: "kg", min: 30, max: 250 },
  { field: "waistCm", label: "Waist, in cm (optional)", unit: "cm", min: 40, max: 200 },
] as const;

/** Typed, or read from a photo. The same form is in the setup and in Settings. */
export function YourBody({ draft, problems, change }: Props) {
  const form = useRef<HTMLDivElement>(null);
  const hasAccount = useContext(HasAccount);
  const today = () => localDate(new Date().toISOString(), draft.timeZone);
  const type = (field: BodyField, value: Draft[BodyField]) => change(typeIn(draft, field, value));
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
      {!hasAccount && <Banner>This is a demo. Please use made-up numbers, not your real health details.</Banner>}
      <div ref={form} tabIndex={-1} role="group" aria-label="Your numbers" className={styles.numbers}>
        {FIELDS.map(({ field, label, unit, min, max }) => (
          <div key={field}>
            <Stepper label={label} hint={markOf(field)} value={draft[field]} min={min} max={max} decimals error={problems[field]} onChange={(value) => type(field, value)} />
            {insteadOf(field, (value) => `${value} ${unit}`)}
          </div>
        ))}
        {draft.measuredOn !== null && (
          <div>
            <Field type="date" label="Measured on" hint={markOf("measuredOn")} max={today()} value={draft.measuredOn} error={problems.measuredOn}
              onChange={(event) => type("measuredOn", event.target.value)} />
            {insteadOf("measuredOn", (value) => sayDate(String(value)))}
          </div>
        )}
      </div>
      <FromPhoto kind="measurements" onDraft={(read) => read.kind === "measurements" && change(fillIn(draft, read, today()))} />
      <p className={styles.soft}>We use this only to choose safer moves.</p>
    </>
  );
}
