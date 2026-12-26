"use client";

import { type FormEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/Button";
import { ChipGroup } from "@/components/ui/ChipGroup";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { TimeField } from "@/components/ui/Field";
import { useKeepSheetOpen } from "@/components/ui/Sheet";
import type { HomeView, WorkoutCard } from "@/contracts/calls";
import type { Decision } from "@/domain/schedule";
import { ApiError } from "../api";
import { type Problem, problemOf } from "./useHome";
import { dayOf, readSuggestion, sayMoved, timeOf } from "./words";
import { useApi } from "../useApi";

interface Props {
  workout: WorkoutCard;
  home: HomeView;
  onSaved: (home: HomeView, news: string) => void;
  onStale: () => void;
  onClose: () => void;
}

const DAYS = [{ value: "today", label: "Today" }, { value: "tomorrow", label: "Tomorrow" }] as const;

export function ChangeTime({ workout, home, onSaved, onStale, onClose }: Props) {
  const api = useApi();
  const { serverNow, timeZone } = home;
  const [day, setDay] = useState<"today" | "tomorrow">(workout.date === dayOf(serverNow, timeZone) ? "today" : "tomorrow");
  const [time, setTime] = useState(timeOf(workout.startAt, timeZone));
  const [missing, setMissing] = useState(false);
  const [saving, setSaving] = useState<"form" | "suggestion" | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [isClosed, setClosed] = useState(false);
  const save = useRef<HTMLButtonElement>(null);
  useKeepSheetOpen(saving !== null);

  const forget = () => {
    setMissing(false);
    setProblem(null);
    setSuggestion(null);
  };

  const send = async (decision: Decision, from: "form" | "suggestion") => {
    setSaving(from);
    setProblem(null);
    try {
      const { home: next, ...result } = await api.decide(workout.id, decision);
      onSaved(next, sayMoved(result, timeZone));
    } catch (error) {
      const { code, details } = error instanceof ApiError ? error : {};
      flushSync(() => {
        setSaving(null);
        setProblem(problemOf(error));
        setSuggestion(code === "TIME_PAST" && readSuggestion(details?.suggestion) ? String(details?.suggestion) : null);
        setClosed(code === "WORKOUT_CLOSED");
      });
      // The tapped button can be gone, and with it the focus.
      if (document.activeElement === document.body) save.current?.focus();
      if (code === "WORKOUT_CLOSED") onStale();
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!time) return setMissing(true);
    void send({ action: "move", to: { day, time } }, "form");
  };
  const take = () => {
    const decision = readSuggestion(suggestion);
    if (decision) void send(decision, "suggestion");
  };

  if (isClosed && problem) return <Closed problem={problem} onClose={onClose} />;
  return (
    <form onSubmit={submit} style={{ display: "grid", gap: "1.25rem" }} noValidate>
      <ChipGroup
        label="Day"
        options={DAYS}
        value={day}
        onChange={(value) => {
          forget();
          setDay(value);
        }}
      />
      <TimeField
        label="Time"
        value={time}
        error={missing ? "Choose a time." : null}
        onChange={(value) => {
          forget();
          setTime(value);
        }}
      />
      {problem && <ErrorNote error={problem} />}
      {suggestion && (
        <Button autoFocus onClick={take} busy={saving === "suggestion"} busyText="Saving…" disabled={saving !== null}>
          {suggestion.charAt(0).toUpperCase() + suggestion.slice(1)}
        </Button>
      )}
      <Button ref={save} type="submit" tone={suggestion ? "plain" : "main"} busy={saving === "form"} busyText="Saving…" disabled={saving !== null}>
        Save
      </Button>
    </form>
  );
}

/** Instead of the form, once the workout was closed somewhere else: nothing in it can work any more. */
export function Closed({ problem, onClose }: { problem: Problem; onClose: () => void }) {
  return (
    <>
      <ErrorNote error={problem} />
      <Button autoFocus onClick={onClose}>
        Okay
      </Button>
    </>
  );
}
