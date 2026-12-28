import type { ReactNode } from "react";
import styles from "./talk.module.css";

/** One thing that was said. While it waits, three dots stand for the words. */
export function Bubble({ who, children, isWaiting = false }: { who: "you" | "maaya"; children: ReactNode; isWaiting?: boolean }) {
  return (
    <div className={`${styles.bubble} ${styles[who]}`}>
      <span className={styles.unseen}>{who === "you" ? "You: " : "Maaya: "}</span>
      {isWaiting ? <span className={styles.dots} role="img" aria-label="is thinking"><i /><i /><i /></span> : children}
    </div>
  );
}
