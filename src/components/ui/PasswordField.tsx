"use client";

import { type ComponentProps, type ReactNode, useState } from "react";
import { FieldFrame } from "./Field";
import styles from "./ui.module.css";

interface Props extends Omit<ComponentProps<"input">, "id" | "type"> { label: string; hint?: ReactNode; error?: string | null }

/** A password, with a button in the field that shows what was typed. */
export function PasswordField({ label, hint, error, className, ...input }: Props) {
  const [isShown, setShown] = useState(false);
  return (
    <FieldFrame label={label} hint={hint} error={error}>
      {(ids) => (
        <div className={styles.secret}>
          <input {...input} {...ids} type={isShown ? "text" : "password"} className={[styles.input, className].filter(Boolean).join(" ")} />
          <button type="button" aria-label="Show password" aria-pressed={isShown} onClick={() => setShown(!isShown)}>
            <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true">
              <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
              <circle cx="12" cy="12" r="2.8" />
              {isShown && <path d="M4 4l16 16" />}
            </svg>
          </button>
        </div>
      )}
    </FieldFrame>
  );
}
