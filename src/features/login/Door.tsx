import type { ReactNode } from "react";
import { Mark } from "@/components/ui/Mark";
import styles from "./login.module.css";

/** The picture at the top of the sign-in page, taken from the intro page. */
export function Door({ children }: { children: ReactNode }) {
  return (
    <main className={styles.door}>
      <div className={styles.scene} aria-hidden="true">
        <p className={styles.letters}>MAAYA</p>
        <Mark className={styles.figure} />
      </div>
      {children}
    </main>
  );
}
