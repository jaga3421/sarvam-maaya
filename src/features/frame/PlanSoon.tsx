import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { FocusHeading } from "@/components/ui/FocusHeading";
import styles from "./frame.module.css";

/** Holds the place until the page with the seven days is there. */
export function PlanSoon() {
  return (
    <main className={styles.page}>
      <FocusHeading>My workout plan</FocusHeading>
      <Card className={styles.soon}>
        <p>Your next workouts are on the home page.</p>
        <Link href="/app/home" className={styles.button}>Go to home</Link>
      </Card>
    </main>
  );
}
