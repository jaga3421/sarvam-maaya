import type { WorkoutView } from "@/contracts/calls";
import { ownCommands } from "@/domain/commands";
import { HANDS_FREE_TEXT } from "@/domain/notices";
import type { HandsFree as Heard } from "./useHandsFree";
import styles from "./workout.module.css";

interface Props { handsFree: Heard; ownLanguage?: WorkoutView["ownLanguage"]; isShort?: boolean }

/** The switch, the words that work, and what was understood. While a clock runs, only what is needed then. */
export function HandsFree({ handsFree: { isOn, isListening, text, turn }, ownLanguage, isShort = false }: Props) {
  const own = ownLanguage && ownCommands(ownLanguage.code);
  return (
    <section className={styles.handsFree} aria-label="Hands-free">
      <label className={styles.check}>
        <input type="checkbox" role="switch" checked={isOn} onChange={(event) => turn(event.target.checked)} />
        Hands-free
      </label>
      <p role="status">{text || (isListening ? "Listening." : isOn ? "Starting the microphone…" : "")}</p>
      {!isShort && (
        <>
          <p>You can say in English: “done”, “next”, “rest more”, “how many left”, “stop”, “it hurts”.{!own && " You can also say in Tamil or Hindi that something hurts."}</p>
          {own && <p>In {ownLanguage.name}: <span lang={ownLanguage.code}>{own.map((words) => `“${words}”`).join(", ")}</span>.</p>}
          <p className={styles.soft}>{HANDS_FREE_TEXT}</p>
        </>
      )}
    </section>
  );
}
