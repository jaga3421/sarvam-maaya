import Link from "next/link";
import { notFound } from "next/navigation";
import styles from "@/features/lab/lab.module.css";
import { NoteTest, type NoteWords } from "@/features/lab/NoteTest";
import { SignedIn } from "@/features/SignedIn";
import { canOpenLab, ownerOfVisitor } from "@/server/session";

const EXAMPLES = [
  "Push-ups 10, 8, 6 pannen, konjam hard-a irundhuchu", "Three sets of squats, twelve each", "Plank 30 seconds twice, knee konjam valikkudhu",
  "Did my curls with 3 kilos, ten reps", "Good workout today",
];

const WORDS: NoteWords = {
  loading: "Looking for today’s workout…",
  none: "There is no open workout today. Choose a sample person again.",
  transcript: "Heard",
  output: "Raw output",
  draft: "Draft",
  nothing: "nothing",
  right: "Every number right?",
  yes: "Yes",
  no: "No",
  invented: "Any number that you did not say?",
  restart: "Start over",
  report: {
    title: "Result", copy: "Copy the result", copied: "Copied", copyFailed: "Could not copy. Select the text instead.",
    name: "T7 Voice notes", note: "Note", total: "Fully right", numbers: "found",
  },
};

export default async function DictateLabPage() {
  if (!(await canOpenLab())) notFound();
  const owner = await ownerOfVisitor();
  return (
    <SignedIn key={owner} owner={owner}><main className={styles.page}>
      <Link href="/app/lab" className={styles.back}>Back to the lab</Link>
      <h1>T7. Voice notes</h1>
      <p>Each recording is one real, paid request to Sarvam. Nothing is saved here. The result to copy has no words that you said.</p>
      <ol className={styles.steps}>
        <li>
          Say these five, one at a time, and then five of your own with numbers.
          <ul className={styles.missing}>{EXAMPLES.map((example) => <li key={example}>“{example}”</li>)}</ul>
        </li>
        <li>After each one, compare the draft with what you said, and answer the two questions.</li>
        <li>It passes with at least nine of ten fully right and no invented number. The fifth example has no number: it must stay a note.</li>
      </ol>
      <NoteTest words={WORDS} />
    </main></SignedIn>
  );
}
