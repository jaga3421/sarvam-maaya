"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Stepper, type StepperValue } from "@/components/ui/Stepper";

/** For somebody who has no weight yet. The words are fixed. */
export const FIRST_WEIGHT = "Pick a weight that you could lift about five more times when the set is over.";
const MOST_KG = 200;

/** The weight for the sets that come. `onChoose` gets 0 when there is none. */
export function ChooseWeight({ first, onChoose }: { first: number | null; onChoose: (weightKg: number) => void }) {
  const [value, setValue] = useState<StepperValue>(first);
  const [isWrong, setWrong] = useState(false);
  const choose = () => {
    const isFine = value === null || (typeof value === "number" && value >= 0 && value <= MOST_KG);
    setWrong(!isFine);
    if (isFine) onChoose(typeof value === "number" ? value : 0);
  };
  return (
    <>
      <p>{FIRST_WEIGHT}</p>
      <Stepper label="Weight, in kg" hint="In each hand, or of the one that you hold." value={value} min={0} max={MOST_KG} step={0.5} onChange={setValue}
        error={isWrong ? `Enter 0 to ${MOST_KG} kg, or leave it empty.` : null} />
      <Button onClick={choose}>Use this weight</Button>
    </>
  );
}
