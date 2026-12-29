import { Button } from "@/components/ui/Button";
import type { WorkoutView } from "@/contracts/calls";
import { ownCommands } from "@/domain/commands";
import { HANDS_FREE_TEXT } from "@/domain/notices";
import type { HandsFree as Heard } from "./useHandsFree";
import styles from "./workout.module.css";

interface Props {
  handsFree: Heard;
  ownLanguage?: WorkoutView["ownLanguage"];
  /** While a clock runs, only what is needed then. */
  isShort?: boolean;
  /** The person asked for voice help in the setup. Then it stands before the move, and `HandsFreeWords` follow after it. */
  isWanted?: boolean;
}

/**
 * The switch, and what was understood. The words that work are only there while it listens, and one quiet line is all
 * when it cannot work. Only a tap turns it on, because the browser wants one.
 */
export function HandsFree({ handsFree: { isOn, isListening, text, trouble, turn }, ownLanguage, isShort = false, isWanted = false }: Props) {
  return (
    <section className={[styles.handsFree, trouble ? styles.trouble : isWanted && styles.wanted].filter(Boolean).join(" ")} aria-label="Hands-free">
      {!trouble && isWanted && !isOn && <p>You wanted voice help. Turn it on.</p>}
      {!trouble && (
        <label className={styles.check}>
          <input type="checkbox" role="switch" checked={isOn} onChange={(event) => turn(event.target.checked)} />
          Hands-free
        </label>
      )}
      <p role="status">{text || (isListening ? "Listening." : isOn ? "Starting the microphone…" : "")}</p>
      {trouble === "again" && <Button tone="quiet" onClick={() => turn(true)}>Try again</Button>}
      {!trouble && !isShort && !isWanted && isListening && <HandsFreeWords ownLanguage={ownLanguage} />}
      {!trouble && !isShort && (!isWanted || !isOn) && <p className={styles.soft}>{HANDS_FREE_TEXT}</p>}
    </section>
  );
}

export function HandsFreeWords({ ownLanguage }: Pick<Props, "ownLanguage">) {
  const own = ownLanguage && ownCommands(ownLanguage.code);
  return (
    <>
      <p>You can say in English: “done”, “next”, “rest more”, “how many left”, “stop”, “it hurts”.{!own && " You can also say in Tamil or Hindi that something hurts."}</p>
      {own && <p>In {ownLanguage.name}: <span lang={ownLanguage.code}>{own.map((words) => `“${words}”`).join(", ")}</span>.</p>}
    </>
  );
}
