"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import type { SecondReading } from "@/contracts/reading";
import { amountsIn } from "@/domain/numbers";

interface Props {
  note: string;
  isBlocked: boolean;
  /** Null: no answer. Undefined: nobody needs it any more. */
  look: (note: string) => Promise<SecondReading | null | undefined>;
  onRead: (reading: SecondReading) => void;
}

/** Puts the sets of a typed note into the boxes, to be checked. Only there when the note has a number in it. */
export function ReadNote({ note, isBlocked, look, onRead }: Props) {
  const [isReading, setReading] = useState(false);
  const [told, setTold] = useState("");
  const read = async () => {
    setTold("");
    setReading(true);
    const reading = await look(note.trim());
    setReading(false);
    if (reading === undefined) return;
    const isFilled = !!reading?.moves.some(({ sets }) => sets.length > 0);
    if (reading) onRead(reading);
    setTold(!reading ? "We could not read that now. Type the numbers instead." : isFilled ? "Filled in. Check the marked numbers." : "We found no sets in your note.");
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
