import type { ReactNode } from "react";
import styles from "./ui.module.css";

const ICONS = {
  info: "M12 11v6M12 7.2v.1",
  warn: "M12 6.5v7M12 17v.1",
  bad: "M8.5 8.5l7 7M15.5 8.5l-7 7",
};

export function Banner({ tone = "info", children }: { tone?: "info" | "warn" | "bad"; children: ReactNode }) {
  return (
    <div className={`${styles.banner} ${styles[tone]}`}>
      <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path d={ICONS[tone]} />
      </svg>
      <div>{children}</div>
    </div>
  );
}
