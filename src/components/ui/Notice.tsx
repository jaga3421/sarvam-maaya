import type { ReactNode } from "react";
import { Mark } from "./Mark";
import styles from "./Notice.module.css";
import ui from "./ui.module.css";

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

/** The way out for signed-in pages. It loads the page anew, so nothing of what went wrong stays. */
export const GoHome = () => (
  <div>
    {/* oxlint-disable-next-line next/no-html-link-for-pages -- a full load, see above */}
    <a href="/app/home" className={`${ui.button} ${ui.main} ${styles.home}`}>Go to Home</a>
  </div>
);
