"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Sheet } from "@/components/ui/Sheet";
import { announce } from "@/components/ui/Status";
import { CALL_IDEAS_TEXT, RETENTION_TEXT } from "@/domain/notices";
import type { Consents } from "@/domain/types";
import { ApiError } from "../api";
import { ONLY_WHILE_OPEN, turnOn } from "../push/Notifications";
import styles from "./consent.module.css";
import { useApi } from "../useApi";

interface Props {
  open: boolean;
  /** Closed without an answer. */
  onClose: () => void;
  /** Answered, and a yes is saved. The sheet stays open until the page closes it or leaves. */
  onAnswer: (granted: boolean) => void;
  /** A yes is saved. Comes before `onAnswer`, which waits for the question about notifications. */
  onSaved?: (consents: Consents) => void;
}

/** Asks whether the coach may call. Only a tap on "Yes" agrees. */
export function CallsConsent({ open, onClose, onAnswer, onSaved }: Props) {
  const api = useApi();
  const [saving, setSaving] = useState(false);
  // The consent is saved and the browser is still asking about notifications. Some browsers never get an answer.
  const [asking, setAsking] = useState(false);
  const isOver = useRef(false);
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null);

  const finish = (canRing: boolean) => {
    if (isOver.current) return;
    isOver.current = true;
    if (!canRing) announce(ONLY_WHILE_OPEN);
    onAnswer(true);
    setSaving(false);
    setAsking(false);
  };

  const agree = async () => {
    const notifications = turnOn(api.owner);   // before anything is awaited, or an iPhone does not ask
    isOver.current = false;
    setSaving(true);
    setError(null);
    try {
      const { consents } = await api.setConsent({ kind: "calls", granted: true });
      onSaved?.(consents);
      setAsking(true);
      finish(await notifications);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason : { message: "Something went wrong. Try again.", retryable: true });
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} title="Let Maaya call you?" onClose={() => (asking ? finish(false) : !saving && onClose())}>
      <div className={styles.words}>
        <p>Maaya is an AI gym buddy, not a person. She rings you before and after a workout.</p>
        <p>Sarvam AI runs the voice service. It records and transcribes each call. {RETENTION_TEXT}</p>
        <p>{CALL_IDEAS_TEXT}</p>
        <p>You can turn calls off in Settings at any time.</p>
      </div>
      {error && <ErrorNote error={error} />}
      <div className={styles.answers}>
        <Button busy={saving} busyText={asking ? "Now allow notifications…" : "Saving…"} onClick={agree}>Yes, call me</Button>
        {asking
          ? <Button tone="plain" onClick={() => finish(false)}>Go on without notifications</Button>
          : <Button tone="plain" disabled={saving} onClick={() => onAnswer(false)}>Not now</Button>}
      </div>
    </Sheet>
  );
}
