"use client";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { announce } from "@/components/ui/Status";
import styles from "./lab.module.css";

export interface ReportWords { title: string; copy: string; copied: string; copyFailed: string }
export type ReportLine = readonly [label: string, value: string | number];

/** The result of a test as plain text, ready to paste into a message. */
export function Report({ name, lines, words }: { name: string; lines: readonly ReportLine[]; words: ReportWords }) {
  const text = [name, ...lines.map(([label, value]) => `${label}: ${value}`)].join("\n");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      announce(words.copied);
    } catch {
      announce(words.copyFailed);
    }
  };
  return (
    <Card className={styles.stack}>
      <h2>{words.title}</h2>
      <pre className={styles.report}>{text}</pre>
      <Button tone="plain" onClick={() => void copy()}>
        {words.copy}
      </Button>
    </Card>
  );
}
