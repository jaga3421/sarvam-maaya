import { type FormEvent, type RefObject, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { MicButton } from "@/components/ui/MicButton";
import { TALK_WORDS } from "@/contracts/talk";
import type { Off, Step } from "./turns";
import styles from "./talk.module.css";

const LINES: Record<Step, string> = {
  ready: "Tap and talk, or type",
  opening: "Opening the microphone…",
  recording: "Listening… tap when you are done",
  hearing: "Writing it down…",
  thinking: "Maaya is thinking…",
  speaking: "Maaya is talking",
};
const OFF: Record<Off, string> = {
  refused: "Microphone is off. You can type, or turn it on in your browser.",
  noRecorder: "This browser cannot record. You can type.",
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
  /** A typed line. */
  onSend: (words: string) => void;
  onTap: () => void; onQuiet: () => void; onRetry: () => void;
  /** Opens the question about pain that was put away. Null when there is none. */
  onQuestion: (() => void) | null;
}

/** The lower part of the chat: what happens now, a line to type in, and the one large microphone. */
export function TalkMic({ step, off, trouble, meter, typing, offersTyping, isWaiting, onSend, onTap, onQuiet, onRetry, onQuestion }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const [words, setWords] = useState("");
  const isFree = !isWaiting && (step === "ready" || step === "speaking");
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (!isFree || !words.trim()) return;
    onSend(words.trim());
    setWords("");
  };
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
      <div className={styles.bar}>
        <form onSubmit={send} className={styles.line}>
          <input
            type="text" aria-label="Type to Maaya" placeholder="Type here" enterKeyHint="send" autoComplete="off" maxLength={TALK_WORDS}
            value={words} onChange={(event) => setWords(event.target.value)}
          />
          <Button type="submit" className={styles.send} disabled={!isFree || !words.trim()}>Send</Button>
        </form>
        <MicButton ref={button} size="large" label="Talk" isOn={isOn} isBusy={step === "hearing" || step === "thinking"} disabled={isWaiting || off === "noRecorder" || off === "today"} onClick={onTap} />
      </div>
    </div>
  );
}
