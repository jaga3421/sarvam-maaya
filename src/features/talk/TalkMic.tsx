import { type RefObject, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { MicButton } from "@/components/ui/MicButton";
import type { Off, Step } from "./turns";
import styles from "./talk.module.css";

const LINES: Record<Step, string> = {
  ready: "Tap and talk",
  opening: "Opening the microphone…",
  recording: "Listening… tap when you are done",
  hearing: "Writing it down…",
  thinking: "Maaya is thinking…",
  speaking: "Maaya is talking",
};
const OFF: Record<Off, string> = {
  refused: "Microphone is off. Turn it on in your browser.",
  noRecorder: "This browser cannot record.",
  today: "That was all for today. You can type your sets.",
};

interface Props {
  step: Step; off: Off | null; trouble: string | null;
  meter: RefObject<HTMLDivElement | null>;
  /** Where the sets can be typed. */
  typing: string;
  /** They came to tell their sets, so typing is offered from the start. */
  offersTyping: boolean;
  /** What the talk is about has not loaded yet. */
  isWaiting: boolean;
  onTap: () => void; onQuiet: () => void; onRetry: () => void;
  /** Opens the question about pain that was put away. Null when there is none. */
  onQuestion: (() => void) | null;
}

/** The lower part of the chat: what happens now, and the one large microphone. */
export function TalkMic({ step, off, trouble, meter, typing, offersTyping, isWaiting, onTap, onQuiet, onRetry, onQuestion }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const isOn = step === "opening" || step === "recording";
  return (
    <div ref={meter} className={styles.mic}>
      {onQuestion && <Button tone="plain" disabled={step !== "ready" && step !== "speaking"} onClick={onQuestion}>Answer the question</Button>}
      <p role="status">{off ? OFF[off] : trouble ?? (isWaiting ? "First we need your workout of yesterday." : LINES[step])}</p>
      {(off || (offersTyping && step === "ready")) && <a href={typing} className={styles.link}>Type my sets</a>}
      {!off && trouble && step === "ready" && <Button tone="quiet" onClick={onRetry}>Try again</Button>}
      {step === "speaking" && (
        <Button tone="quiet" onClick={() => {
          onQuiet();
          button.current?.focus({ preventScroll: true });   // this one goes away
        }}>Stop the sound</Button>
      )}
      <MicButton ref={button} size="large" label="Talk" isOn={isOn} isBusy={step === "hearing" || step === "thinking"} disabled={isWaiting || off === "noRecorder" || off === "today"} onClick={onTap} />
    </div>
  );
}
