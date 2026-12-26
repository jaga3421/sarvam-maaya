"use client";

import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { TimeField } from "@/components/ui/Field";
import { useKeepSheetOpen } from "@/components/ui/Sheet";
import type { Decision } from "@/domain/schedule";
import type { Id } from "@/domain/types";
import { ApiError } from "../api";
import { type Problem, problemOf } from "../home/useHome";
import { readSuggestion } from "../home/words";
import { useApi } from "../useApi";

/** "Later today" in a call: a time, and another offer when that time has passed. */
export function PickTime({ workoutId, onSaved }: { workoutId: Id; onSaved: (decision: Decision) => void }) {
  const api = useApi();
  const [time, setTime] = useState("");
  const [isMissing, setMissing] = useState(false);
  const [saving, setSaving] = useState<"time" | "offer" | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  useKeepSheetOpen(saving !== null);
  const [offer, setOffer] = useState<{ label: string; decision: Decision } | null>(null);

  const save = async (decision: Decision, from: "time" | "offer") => {
    setSaving(from);
    setProblem(null);
    try {
      await api.decide(workoutId, decision);
      onSaved(decision);
    } catch (error) {
      setSaving(null);
      setProblem(problemOf(error));
      const label = error instanceof ApiError && error.code === "TIME_PAST" ? String(error.details?.suggestion) : "";
      const other = readSuggestion(label);
      setOffer(other && { label: label.charAt(0).toUpperCase() + label.slice(1), decision: other });
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!time) return setMissing(true);
    void save({ action: "move", to: { day: "today", time } }, "time");
  };

  return (
    <form onSubmit={submit} style={{ display: "grid", gap: "1.25rem" }} noValidate>
      <TimeField
        label="New time today"
        value={time}
        error={isMissing ? "Choose a time." : null}
        onChange={(value) => {
          setTime(value);
          setMissing(false);
          setProblem(null);
          setOffer(null);
        }}
      />
      {problem && <ErrorNote error={problem} />}
      {offer && (
        <Button autoFocus busy={saving === "offer"} busyText="Saving…" disabled={saving !== null} onClick={() => void save(offer.decision, "offer")}>
          {offer.label}
        </Button>
      )}
      <Button type="submit" tone={offer ? "plain" : "main"} busy={saving === "time"} busyText="Saving…" disabled={saving !== null}>
        Save
      </Button>
    </form>
  );
}
