import type { Ref } from "react";
import styles from "./MicButton.module.css";

interface Props {
  isOn: boolean;
  /** Ignores taps, and keeps the keyboard focus. */
  isBusy?: boolean;
  /** Stays the same while it is on: a screen reader says "pressed". */
  label: string;
  size?: "normal" | "large";
  onClick: () => void;
  disabled?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** The round microphone. A ring around it grows with `--level`, from 0 to 1, when something above sets that. */
export function MicButton({ isOn, isBusy = false, label, size = "normal", onClick, disabled = false, ref }: Props) {
  return (
    <button
      ref={ref}
      type="button"
      className={[styles.mic, size === "large" && styles.large, isOn && styles.on].filter(Boolean).join(" ")}
      aria-label={label}
      aria-pressed={isOn}
      disabled={disabled && !isBusy}
      aria-disabled={isBusy || undefined}
      aria-busy={isBusy || undefined}
      onClick={isBusy ? undefined : onClick}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="8.5" y="2.5" width="7" height="12" rx="3.5" />
        <path d="M5 11.5a7 7 0 0 0 14 0M12 18.5V22M8.5 22h7" />
      </svg>
    </button>
  );
}
