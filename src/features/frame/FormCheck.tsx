import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { FocusHeading } from "@/components/ui/FocusHeading";
import styles from "./frame.module.css";

export function FormCheck() {
  return (
    <main className={styles.page}>
      <FocusHeading>Form check</FocusHeading>
      <Card className={styles.soon}>
        <p className={styles.tag}>Coming soon</p>
        <p>Soon Maaya can watch your moves through your camera and help you to do them well.</p>
        <Link href="/app/talk" className={styles.button}>Talk to Maaya</Link>
      </Card>
    </main>
  );
}
