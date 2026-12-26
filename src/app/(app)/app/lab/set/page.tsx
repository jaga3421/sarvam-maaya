import Link from "next/link";
import { notFound } from "next/navigation";
import styles from "@/features/lab/lab.module.css";
import { SetTest, type SetWords } from "@/features/lab/SetTest";
import { SignedIn } from "@/features/SignedIn";
import { canOpenLab, ownerOfVisitor } from "@/server/session";

const WORDS: SetWords = {
  reps: "Push-ups",
  shallow: "Not deep enough",
  sagging: "Hips dropped",
  send: "Send this set",
  sending: "Sending…",
  wrong: "Enter 1 to 200 push-ups, and no more mistakes than push-ups.",
  none: "There is no open workout with push-ups today. Choose the sample beginner, or change today’s type to calisthenics.",
  loading: "Looking for today’s push-ups…",
  report: {
    title: "Result",
    copy: "Copy the result",
    copied: "Copied",
    copyFailed: "Could not copy. Select the text instead.",
    name: "Simulated set",
    set: "Push-ups, not deep enough, hips dropped",
    before: "Mistake before",
    after: "Mistake after",
    nothing: "none",
  },
};

export default async function SetLabPage() {
  if (!(await canOpenLab())) notFound();
  const owner = await ownerOfVisitor();
  return (
    <SignedIn key={owner} owner={owner}><main className={styles.page}>
      <Link href="/app/lab" className={styles.back}>Back to the lab</Link>
      <h1>Simulated set</h1>
      <p>This sends a made-up result for today’s push-ups. No camera takes part. Never show it as if one did.</p>
      <ol className={styles.steps}>
        <li>Choose how many push-ups there were and how many were wrong.</li>
        <li>Send the set, and compare the mistake before and after.</li>
        <li>10 with 3 wrong gives “open, 0.3”. In a later workout, 10 with 1 wrong gives “improving”.</li>
      </ol>
      <SetTest words={WORDS} />
    </main></SignedIn>
  );
}
