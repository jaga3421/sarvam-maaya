"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { MoveFields } from "../log/MoveFields";
import type { MoveRow, Wrong } from "../log/rows";
import styles from "./cards.module.css";

interface Props {
  open: boolean; rows: MoveRow[]; wrong: Wrong[];
  onChange: (index: number, row: MoveRow) => void;
  /** Closed in another way. What was typed is kept. */
  onClose: () => void;
  onDone: () => void;
}

/** All sets as boxes to type in. */
export function HandSheet({ open, rows, wrong, onChange, onClose, onDone }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const first = open && wrong.length > 0 ? `${wrong[0]!.move}-${wrong[0]!.set}-${wrong[0]!.part}` : null;
  useEffect(() => {
    if (!first) return;
    const box = list.current?.querySelector<HTMLElement>("[aria-invalid]");
    box?.focus();
    box?.scrollIntoView({ block: "center" });
  }, [first]);
  return (
    <Sheet open={open} title="Change your sets" onClose={onClose}>
      {open && (
        <div ref={list} className={styles.hand}>
          <p>Leave a set empty if you did not do it.</p>
          {rows.map((row, i) => (
            <MoveFields key={row.exerciseId} row={row} wrong={wrong.filter(({ move }) => move === i)} onChange={(next) => onChange(i, next)} />
          ))}
          <Button onClick={onDone}>Done</Button>
        </div>
      )}
    </Sheet>
  );
}
