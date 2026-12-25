"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Sheet } from "@/components/ui/Sheet";
import { RETENTION_TEXT } from "@/domain/notices";
import { ApiError, api } from "../api";
import styles from "./consent.module.css";

interface Props {
  open: boolean;
  /** Closed without an answer. */
  onClose: () => void;
  /** Answered, and a yes is saved. The sheet stays open until the page closes it or leaves. */
  onAnswer: (granted: boolean) => void;
}

/** Asks whether the coach may call. Only a tap on "Yes" agrees. */
export function CallsConsent({ open, onClose, onAnswer }: Props) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null);

  const agree = async () => {
    setSaving(true);
    setError(null);
    try {
      await api.setConsent({ kind: "calls", granted: true });
      onAnswer(true);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason : { message: "Something went wrong. Try again.", retryable: true });
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} title="Let the coach call you?" onClose={() => !saving && onClose()}>
      <div className={styles.words}>
        <p>Maaya is an AI coach, not a person. It rings you before and after a workout.</p>
        <p>Sarvam AI runs the voice service. It records and transcribes each call. {RETENTION_TEXT}</p>
        <p>You can turn calls off in Settings at any time.</p>
      </div>
      {error && <ErrorNote error={error} />}
      <div className={styles.answers}>
        <Button busy={saving} busyText="Saving…" onClick={agree}>Yes, call me</Button>
        <Button tone="plain" disabled={saving} onClick={() => onAnswer(false)}>Not now</Button>
      </div>
    </Sheet>
  );
}
