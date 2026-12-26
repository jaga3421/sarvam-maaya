import Link from "next/link";
import { notFound } from "next/navigation";
import styles from "@/features/lab/lab.module.css";
import { canOpenLab } from "@/server/session";

const TESTS = [
  { href: "/app/lab/voice", name: "T1. Live call", what: "Talk to the coach for two minutes." },
  { href: "/app/lab/push", name: "T5a. Push", what: "Ring this phone while it is locked, three times." },
  { href: "/app/lab/dictate", name: "T7. Voice notes", what: "Say ten workouts, and see what the log makes of them." },
  { href: "/app/lab/document", name: "T9. Pages", what: "Send ten made-up pages, and see what is read from them." },
  { href: "/app/lab/set", name: "Simulated set", what: "Send made-up push-ups and see what the coach remembers." },
  { href: "/app/lab/mic", name: "T6a. Microphone", what: "See how often the phone asks, and hear a recording." },
];

export default async function LabPage() {
  if (!(await canOpenLab())) notFound();
  return (
    <main className={styles.page}>
      <h1>Lab</h1>
      <ul className={styles.links}>
        {TESTS.map(({ href, name, what }) => (
          <li key={href}>
            <Link href={href} prefetch={false}>
              <b>{name}</b>
              <span>{what}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
