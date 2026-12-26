"use client";

import { type ReactNode, useEffect, useRef } from "react";
import styles from "./ui.module.css";

/** Goes to its message, because on a phone or in a sheet that can be out of sight. Again for each new `on`. */
export function InView({ on, children }: { on: unknown; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "center" });
    box.current?.focus({ preventScroll: true });
  }, [on]);
  return <div ref={box} tabIndex={-1} className={styles.inView}>{children}</div>;
}
