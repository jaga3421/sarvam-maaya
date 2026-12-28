import type { RefObject } from "react";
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
  onTap: () => void; onQuiet: () => void; onRetry: () => void;
}

/** The lower part of the chat: what happens now, and the one large microphone. */
export function TalkMic({ step, off, trouble, meter, typing, onTap, onQuiet, onRetry }: Props) {
  const isOn = step === "opening" || step === "recording";
  return (
    <div ref={meter} className={styles.mic}>
      <p role="status">{off ? OFF[off] : trouble ?? LINES[step]}</p>
      {off && <a href={typing} className={styles.link}>Type my sets</a>}
      {!off && trouble && step === "ready" && <Button tone="quiet" onClick={onRetry}>Try again</Button>}
      {step === "speaking" && <Button tone="quiet" onClick={onQuiet}>Stop the sound</Button>}
      <MicButton size="large" label="Talk" isOn={isOn} isBusy={step === "hearing" || step === "thinking"} disabled={off !== null} onClick={onTap} />
    </div>
  );
}
