"use client";

import { type FormEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ChipGroup } from "@/components/ui/ChipGroup";
import { useKeepSheetOpen } from "@/components/ui/Sheet";
import type { BodyArea } from "@/domain/types";
import { holdSignIn } from "../sign-in-page";
import styles from "./pain.module.css";

const AREAS: { value: BodyArea; label: string }[] = [
  { value: "neck", label: "Neck" }, { value: "shoulder", label: "Shoulder" }, { value: "elbow", label: "Elbow" },
  { value: "wrist", label: "Wrist" }, { value: "back", label: "Back" }, { value: "hip", label: "Hip" },
  { value: "knee", label: "Knee" }, { value: "ankle", label: "Ankle" }, { value: "other", label: "Somewhere else" },
];
export const AREA_LABELS = Object.fromEntries(AREAS.map(({ value, label }) => [value, label])) as Record<BodyArea, string>;
const YES_NO = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] as const;

export interface Pain { area: BodyArea; urgent: boolean }

/** The two questions of "Something hurts", for a sheet. `guess` is a place named in a note. The second is never answered beforehand. */
export function PainQuestions({ guess = null, onReport }: { guess?: BodyArea | null; onReport: (pain: Pain) => Promise<void> }) {
  const [area, setArea] = useState<BodyArea | null>(guess);
  const [urgent, setUrgent] = useState<"yes" | "no" | null>(null);
  const [isAsked, setAsked] = useState(false);
  const [isBusy, setBusy] = useState(false);
  useKeepSheetOpen(isBusy);
  // Something else on the page can find out that the session is over, such as the log that is saved beside the report.
  // The advice comes first, and holds the page itself from then on.
  useEffect(() => holdSignIn(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAsked(true);
    // Whoever is in danger gets the advice at once. The place can wait.
    if (!urgent || (!area && urgent === "no")) return;
    setBusy(true);
    void onReport({ area: area ?? "other", urgent: urgent === "yes" });
  };

  return (
    <form className={styles.questions} onSubmit={submit} noValidate>
      <ChipGroup label="Where does it hurt?" options={AREAS} value={area} onChange={setArea} error={isAsked && !area ? "Choose a place." : null} />
      <ChipGroup
        label="Do you have chest pain, do you feel faint, or can you not catch your breath?"
        options={YES_NO}
        value={urgent}
        onChange={setUrgent}
        error={isAsked && !urgent ? "Choose yes or no." : null}
      />
      <Button type="submit" busy={isBusy} busyText="Saving…">
        Continue
      </Button>
    </form>
  );
}
