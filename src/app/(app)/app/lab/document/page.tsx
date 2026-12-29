import Link from "next/link";
import { notFound } from "next/navigation";
import styles from "@/features/lab/lab.module.css";
import { PageTest, type PageWords } from "@/features/lab/PageTest";
import { PhotoTry, type TryWords } from "@/features/lab/PhotoTry";
import { SignedIn } from "@/features/SignedIn";
import { canOpenLab, ownerOfVisitor } from "@/server/session";

const WORDS: PageWords = {
  kind: "What is on the page?",
  kinds: { measurements: "Measurements", plan: "A workout plan", log: "Sets that were done" },
  file: "A made-up page: JPEG, PNG or PDF, at most 4 MB",
  reading: "Reading your page. This can take up to a minute.",
  time: "Time",
  raw: "Copied from the page",
  draft: "Draft",
  nothing: "nothing",
  late: "no answer in 50 seconds",
  useful: "Is the draft useful?",
  invented: "Any number that is not on the page?",
  yes: "Yes",
  no: "No",
  restart: "Start over",
  report: {
    title: "Result", copy: "Copy the result", copied: "Copied", copyFailed: "Could not copy. Select the text instead.",
    name: "T9 Pages", page: "Page", total: "Useful", quick: "Within 30 seconds",
  },
};

const TRY: TryWords = {
  title: "As people see it", kind: "What do you want to fill in?", kinds: { measurements: "My body", plan: "My plan", log: "My sets" },
  typing: "Type here while a page is being read", draft: "What the form gets", consent: "The switch for Settings",
};

export default async function DocumentLabPage() {
  if (!(await canOpenLab())) notFound();
  const owner = await ownerOfVisitor();
  return (
    <SignedIn key={owner} owner={owner}><main className={styles.page}>
      <Link href="/app/lab" className={styles.back}>Back to the lab</Link>
      <h1>T9. Pages</h1>
      <p>
        Each page is one real, paid request to Sarvam, which may keep it for up to 45 days. Use made-up pages only, never real health papers.
        We save nothing here. The result to copy has only counts and times.
      </p>
      <ol className={styles.steps}>
        <li>Write ten made-up pages by hand: five with measurements and five with a workout plan. At least three in Tamil or mixed.</li>
        <li>Choose what is on the page, then its photo. Compare the draft with the page, and answer the two questions.</li>
        <li>It passes with no number that is not on the page, at least nine of ten useful drafts, and nine of ten within 30 seconds.</li>
      </ol>
      <PageTest words={WORDS} />
      <PhotoTry words={TRY} />
    </main></SignedIn>
  );
}
