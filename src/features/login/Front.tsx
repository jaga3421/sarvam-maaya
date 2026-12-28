import type { ReactNode } from "react";
import { Mark } from "@/components/ui/Mark";
import styles from "./login.module.css";

interface Props {
  /** What stands beside the figure. Without it only the picture is there. */
  words?: ReactNode;
  children: ReactNode;
}

/** The frame of the home page and the sign-in page: a picture, and what somebody can do. Side by side when there is room. */
export function Front({ words, children }: Props) {
  return (
    <div className={styles.page}>
      <main className={words ? styles.front : `${styles.front} ${styles.short}`}>
        <div className={styles.scene}>
          <p className={styles.letters} aria-hidden="true">MAAYA</p>
          {words && <div className={styles.words}>{words}</div>}
          <Mark className={styles.figure} />
        </div>
        <div className={styles.side}>{children}</div>
      </main>
    </div>
  );
}
