import Link from "next/link";
import { notFound } from "next/navigation";
import styles from "@/features/lab/lab.module.css";
import { MicTest, type MicWords } from "@/features/lab/MicTest";
import { canOpenLab } from "@/server/session";

const WORDS: MicWords = {
  first: "Ask for the microphone",
  second: "Ask again",
  restart: "Start over",
  steps: { asking: "Waiting for your answer…", recording: "Recording 3 seconds…", playing: "Playing your recording." },
  play: "Your recording. Press play if you heard nothing.",
  refused: "The microphone did not open. Allow it in the phone’s settings, then ask again.",
  noRecorder: "The microphone opened, but this browser could not record.",
  prompts: "How often did the phone ask you?",
  promptsHint: "Count both rounds.",
  heard: "Did you hear yourself?",
  yes: "yes",
  no: "no",
  report: {
    title: "Result",
    copy: "Copy the result",
    copied: "Copied",
    copyFailed: "Could not copy. Select the text instead.",
    name: "T6a microphone",
    device: "Device",
    installed: "Opened from the Home Screen",
    round: "Round",
    prompts: "Times the phone asked",
    heard: "Heard the recording",
    unknown: "not known",
    allowed: "allowed",
    refused: "refused",
    before: "before",
    after: "after",
    size: "bytes",
    played: "played",
  },
};

export default async function MicLabPage() {
  if (!(await canOpenLab())) notFound();
  return (
    <main className={styles.page}>
      <Link href="/app/lab" prefetch={false} className={styles.back}>
        All tests
      </Link>
      <h1>T6a. Microphone</h1>
      <ol className={styles.steps}>
        <li>On an iPhone, add the site to the Home Screen and open it from there.</li>
        <li>Ask for the microphone, allow it, and say something for three seconds.</li>
        <li>Listen to the recording. The microphone is switched off by then.</li>
        <li>Ask again. The phone should not show the question a second time.</li>
        <li>Fill in what you saw and copy the result. The recording never leaves this page.</li>
      </ol>
      <MicTest words={WORDS} />
    </main>
  );
}
