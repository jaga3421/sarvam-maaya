"use client";

import { type ReactNode, useState } from "react";
import { FieldFrame } from "./Field";
import styles from "./ui.module.css";

/** null when the box is empty. A text is what someone typed that is no number, kept so that a check can refuse it. */
export type StepperValue = number | string | null;

interface Props {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  value: StepperValue;
  min: number;
  max: number;
  step?: number;
  /** Whether a number like 64.5 may be typed. The phone then shows a keypad with a decimal key. */
  decimals?: boolean;
  onChange: (value: StepperValue) => void;
}

/** A number that can be tapped up and down, or typed. */
export function Stepper({ label, hint, error, value, min, max, step = 1, decimals = step % 1 !== 0, onChange }: Props) {
  const number = typeof value === "number" ? value : null;
  // What is being typed, so that "2." is not changed under the user's finger.
  const [draft, setDraft] = useState<string | null>(null);

  const type = (text: string) => {
    setDraft(text);
    const typed = text.trim() === "" ? null : Number(text.replace(",", "."));
    onChange(typed === null || Number.isFinite(typed) ? typed : text);
  };
  const move = (direction: 1 | -1) => {
    setDraft(null);
    const next = number === null ? min : number + direction * step;
    // Rounded, because 0.1 + 0.2 is not 0.3 in floating point.
    onChange(Number(Math.min(max, Math.max(min, next)).toFixed(2)));
  };

  return (
    <FieldFrame label={label} hint={hint} error={error}>
      {(ids) => (
        <div className={styles.stepper}>
          <button type="button" aria-label={`Less: ${label}`} onClick={() => move(-1)} disabled={number !== null && number <= min}>
            <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true">
              <path d="M5 12h14" />
            </svg>
          </button>
          <input
            {...ids}
            className={styles.input}
            inputMode={decimals ? "decimal" : "numeric"}
            autoComplete="off"
            value={draft ?? value ?? ""}
            onChange={(event) => type(event.target.value)}
            onBlur={() => setDraft(null)}
          />
          <button type="button" aria-label={`More: ${label}`} onClick={() => move(1)} disabled={number !== null && number >= max}>
            <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true">
              <path d="M5 12h14M12 5v14" />
            </svg>
          </button>
        </div>
      )}
    </FieldFrame>
  );
}
