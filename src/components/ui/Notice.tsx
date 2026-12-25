import type { ReactNode } from "react";
import { Mark } from "./Mark";
import styles from "./Notice.module.css";

/** A whole page with one thing to say, such as "We could not find that page." */
export function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className={styles.notice}>
      <div className={styles.panel}>
        <Mark />
      </div>
      <h1>{title}</h1>
      {children}
    </main>
  );
}
