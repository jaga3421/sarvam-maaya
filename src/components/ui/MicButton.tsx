import type { Ref } from "react";

interface Props { isOn: boolean; isBusy?: boolean; label: string; size?: "normal" | "large"; onClick: () => void; disabled?: boolean; ref?: Ref<HTMLButtonElement> }

/** Only a plain button until it gets its look. */
export function MicButton({ isOn, isBusy = false, label, onClick, disabled, ref }: Props) {
  return (
    <button ref={ref} type="button" aria-pressed={isOn} aria-busy={isBusy || undefined} disabled={disabled} onClick={isBusy ? undefined : onClick}>
      {label}
    </button>
  );
}
