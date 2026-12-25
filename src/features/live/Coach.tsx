import type { RefObject } from "react";
import { Mark } from "@/components/ui/Mark";
import styles from "./live.module.css";

/** The coach as a sun. It pulses while it rings, and with the voice in a call. */
export function Coach({ isRinging = false, meter }: { isRinging?: boolean; meter?: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={meter} className={`${styles.coach} ${isRinging ? styles.ringing : ""}`} aria-hidden="true">
      <span />
      <span />
      <Mark className={styles.figure} />
    </div>
  );
}
