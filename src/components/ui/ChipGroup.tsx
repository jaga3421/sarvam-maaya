"use client";

import { type ReactNode, useId } from "react";
import styles from "./ui.module.css";

type Props<T extends string | number> = {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  /** One wide option on each line, for a few important choices. */
  stacked?: boolean;
  options: readonly { value: T; label: ReactNode }[];
} & (
  | { multiple?: false; value: T | null; onChange: (value: T) => void }
  | { multiple: true; value: readonly T[]; onChange: (value: T[]) => void }
);

/** Real radio buttons or checkboxes that look like chips. */
export function ChipGroup<T extends string | number>(props: Props<T>) {
  const { label, hint, error, stacked, options } = props;
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");

  const choose = (value: T) => {
    if (!props.multiple) return props.onChange(value);
    props.onChange(props.value.includes(value) ? props.value.filter((one) => one !== value) : [...props.value, value]);
  };

  return (
    <fieldset className={styles.field} data-invalid={error ? "" : undefined} aria-describedby={describedBy || undefined}>
      <legend>{label}</legend>
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
      {/* Above the options, so that it is in sight together with the question. */}
      <div role="alert">
        {error && (
          <p id={`${id}-error`} className={styles.error}>
            {error}
          </p>
        )}
      </div>
      <div className={stacked ? `${styles.chips} ${styles.stacked}` : styles.chips}>
        {options.map((option) => (
          <label key={option.value} className={styles.chip}>
            <input
              type={props.multiple ? "checkbox" : "radio"}
              name={id}
              value={option.value}
              checked={props.multiple ? props.value.includes(option.value) : props.value === option.value}
              onChange={() => choose(option.value)}
            />
            <span>
              <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
              {/* One box, so that a long label breaks into lines and does not push the chip over the edge. */}
              <span>{option.label}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
