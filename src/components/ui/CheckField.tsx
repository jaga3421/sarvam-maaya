"use client";

import { useId } from "react";
import styles from "./ui.module.css";

interface Props { label: string; error?: string | null; checked: boolean; onChange: (checked: boolean) => void }

/** One yes-or-no answer. The whole row can be tapped. */
export function CheckField({ label, error, checked, onChange }: Props) {
  const id = useId();
  return (
    <div className={styles.field} data-field="">
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={checked}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span>{label}</span>
      </label>
      <div role="alert">
        {error && (
          <p id={`${id}-error`} className={styles.error}>
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
