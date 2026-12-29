"use client";

import { type ComponentProps, type ReactNode, useId } from "react";
import styles from "./ui.module.css";

interface Words {
  label: string;
  hint?: ReactNode;
  error?: string | null;
}

interface InputIds {
  id: string;
  "aria-describedby": string | undefined;
  "aria-invalid": true | undefined;
}

/** A label, a hint and an error around any one input, tied together for screen readers. */
export function FieldFrame({ label, hint, error, children }: Words & { children: (ids: InputIds) => ReactNode }) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div className={styles.field} data-field="">
      <label htmlFor={id}>{label}</label>
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
      {children({ id, "aria-describedby": describedBy || undefined, "aria-invalid": error ? true : undefined })}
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

export function Field({ label, hint, error, className, ...input }: Words & Omit<ComponentProps<"input">, "id">) {
  return (
    <FieldFrame label={label} hint={hint} error={error}>
      {(ids) => <input {...input} {...ids} className={[styles.input, className].filter(Boolean).join(" ")} />}
    </FieldFrame>
  );
}

export function SelectField({ label, hint, error, className, ...select }: Words & Omit<ComponentProps<"select">, "id">) {
  return (
    <FieldFrame label={label} hint={hint} error={error}>
      {(ids) => <select {...select} {...ids} className={[styles.input, styles.select, className].filter(Boolean).join(" ")} />}
    </FieldFrame>
  );
}

interface TimeProps extends Words, Omit<ComponentProps<"input">, "id" | "type" | "value" | "onChange"> {
  /** HH:MM, or empty. */
  value: string;
  onChange: (value: string) => void;
}

export function TimeField({ onChange, ...rest }: TimeProps) {
  return <Field {...rest} type="time" onChange={(event) => onChange(event.target.value.slice(0, 5))} />;
}
