"use client";

import { type ReactNode, useState } from "react";
import { FieldFrame } from "./Field";
import styles from "./ui.module.css";

interface Props {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  /** null when the box is empty. */
  value: number | null;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number | null) => void;
}

/** A number that can be tapped up and down, or typed. */
export function Stepper({ label, hint, error, value, min, max, step = 1, onChange }: Props) {
  // What is being typed, so that "2." or an empty box is not changed under the user's finger.
  const [draft, setDraft] = useState<string | null>(null);

  const type = (text: string) => {
    setDraft(text);
    const number = Number(text.replace(",", "."));
    onChange(text.trim() === "" || !Number.isFinite(number) ? null : number);
  };
  const move = (direction: 1 | -1) => {
    setDraft(null);
    const next = value === null ? min : value + direction * step;
    // Rounded, because 0.1 + 0.2 is not 0.3 in floating point.
    onChange(Number(Math.min(max, Math.max(min, next)).toFixed(2)));
  };

  return (
    <FieldFrame label={label} hint={hint} error={error}>
      {(ids) => (
        <div className={styles.stepper}>
          <button type="button" aria-label={`Less: ${label}`} onClick={() => move(-1)} disabled={value !== null && value <= min}>
            <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true">
              <path d="M5 12h14" />
            </svg>
          </button>
          <input
            {...ids}
            className={styles.input}
            inputMode={step % 1 === 0 ? "numeric" : "decimal"}
            autoComplete="off"
            value={draft ?? value ?? ""}
            onChange={(event) => type(event.target.value)}
            onBlur={() => setDraft(null)}
          />
          <button type="button" aria-label={`More: ${label}`} onClick={() => move(1)} disabled={value !== null && value >= max}>
            <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true">
              <path d="M5 12h14M12 5v14" />
            </svg>
          </button>
        </div>
      )}
    </FieldFrame>
  );
}
