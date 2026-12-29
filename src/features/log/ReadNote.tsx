"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import type { SecondReading } from "@/contracts/reading";
import { amountsIn } from "@/domain/numbers";

interface Props {
  note: string;
  isBlocked: boolean;
  /** Null: no answer. Undefined: nobody needs it any more. */
  look: (note: string, isTyped: true) => Promise<SecondReading | null | undefined>;
  onRead: (reading: SecondReading) => void;
}

const HOW = "Type the numbers in the boxes, or write it like this: squats 10, 10, 8 with 10 kg.";

/** Puts the sets of a typed note into the boxes, to be checked. Only there when the note has a number in it. */
export function ReadNote({ note, isBlocked, look, onRead }: Props) {
  const [isReading, setReading] = useState(false);
  const [told, setTold] = useState("");
  const read = async () => {
    setTold("");
    setReading(true);
    const reading = await look(note.trim(), true);
    setReading(false);
    if (reading === undefined) return;
    const sets = reading?.moves.flatMap((move) => move.sets) ?? [];
    const isWeightOnly = sets.length > 0 && sets.every(({ reps, holdSeconds }) => reps === null && holdSeconds === null);
    if (reading) onRead(reading);
    setTold(!reading ? `We could not read that now. ${HOW}` : isWeightOnly ? "The kg are filled in. Check the number of reps too."
      : sets.length > 0 ? "Filled in. Check the marked numbers." : `We found no sets in your note. ${HOW}`);
  };
  if (!isReading && !told && amountsIn(note).size === 0) return null;
  return (
    <div>
      <Button tone="quiet" busy={isReading} busyText="Reading your note…" disabled={isBlocked} onClick={() => void read()}>Fill in the sets from this note</Button>
      <small>This sends your note to Sarvam.</small>
      <p role="status">{told}</p>
    </div>
  );
}
