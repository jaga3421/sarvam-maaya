import type { ComponentProps } from "react";
import styles from "./ui.module.css";

interface Props extends ComponentProps<"button"> {
  tone?: "main" | "plain" | "quiet" | "danger";
  busy?: boolean;
  /** Shown while busy, such as "Saving…". The width does not change. */
  busyText?: string;
}

export function Button({ tone = "main", busy = false, busyText, disabled, className, children, onClick, ...rest }: Props) {
  return (
    <button
      type="button"
      {...rest}
      className={[styles.button, styles[tone], className].filter(Boolean).join(" ")}
      // A disabled button loses the keyboard focus, so a busy one only ignores taps. That also stops a second submit.
      disabled={disabled && !busy}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={busy ? (event) => event.preventDefault() : onClick}
    >
      <span className={busy && busyText ? styles.unseen : undefined}>{children}</span>
      {busyText && <span className={busy ? undefined : styles.unseen}>{busyText}</span>}
    </button>
  );
}
