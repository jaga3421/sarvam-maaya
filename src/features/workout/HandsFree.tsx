import { HANDS_FREE_TEXT } from "@/domain/notices";
import type { HandsFree as Heard } from "./useHandsFree";
import styles from "./workout.module.css";

/** The switch, the words that work, and what was understood. While a clock runs, only what is needed then. */
export function HandsFree({ handsFree: { isOn, isListening, text, turn }, isShort = false }: { handsFree: Heard; isShort?: boolean }) {
  return (
    <section className={styles.handsFree} aria-label="Hands-free">
      <label className={styles.check}>
        <input type="checkbox" role="switch" checked={isOn} onChange={(event) => turn(event.target.checked)} />
        Hands-free
      </label>
      <p role="status">{text || (isListening ? "Listening." : isOn ? "Starting the microphone…" : "")}</p>
      {!isShort && (
        <>
          <p>Say “done”, “next”, “rest more”, “how many left”, “stop” or “it hurts”, in English.</p>
          <p className={styles.soft}>{HANDS_FREE_TEXT}</p>
        </>
      )}
    </section>
  );
}
