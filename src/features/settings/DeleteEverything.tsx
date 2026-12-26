"use client";

import { type FormEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Field } from "@/components/ui/Field";
import { InView } from "@/components/ui/InView";
import { useKeepSheetOpen } from "@/components/ui/Sheet";
import { DELETE_WORD } from "@/contracts/me";
import { ApiError } from "../api";
import { type Problem, problemOf } from "../home/useHome";
import { forgetDeleted } from "../leave";
import styles from "./settings.module.css";
import { useApi } from "../useApi";

/** Without an answer nobody knows whether the server did it. */
const isUnknown = (error: ApiError): boolean => error.status === 0 || error.status >= 500;

/** The last question before everything goes, for a sheet. */
export function DeleteEverything({ owner, onKeep }: { owner: string; onKeep: () => void }) {
  const api = useApi();
  const input = useRef<HTMLInputElement>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isBusy, setBusy] = useState(false);
  /** A try went out and no answer came back. */
  const mayBeGone = useRef(false);
  useKeepSheetOpen(isBusy);

  const erase = async (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    if (input.current?.value.trim() !== DELETE_WORD) {
      setWrong(`Type ${DELETE_WORD} in capital letters.`);
      input.current?.focus();
      return;
    }
    setWrong(null);
    setProblem(null);
    setBusy(true);
    try {
      await api.deleteMe();
    } catch (error) {
      const isSignedOut = error instanceof ApiError && error.code === "NOT_SIGNED_IN";
      // Signed out after a try without an answer: that try has done it. Otherwise only the session has ended.
      if (isSignedOut && !mayBeGone.current) return window.location.assign("/login");
      if (!isSignedOut) {
        if (error instanceof ApiError && isUnknown(error)) mayBeGone.current = true;
        setProblem(error instanceof ApiError && error.code === "OTHER_PERSON"
          ? { message: "Somebody else is signed in on this device now. Nothing was deleted.", retryable: false, code: error.code } : problemOf(error));
        setBusy(false);
        return;
      }
    }
    await forgetDeleted(owner);
  };

  return (
    <form className={styles.form} method="post" onSubmit={(event) => void erase(event)} noValidate>
      <p>This removes your profile, workouts, form notes, calls and sign-in. It cannot be undone.</p>
      <p>Sarvam AI may still have copies of your calls, voice notes and photos until its storage time ends.</p>
      <Field
        ref={input} label={`Type ${DELETE_WORD} to confirm`} name="confirm" error={wrong} maxLength={20}
        autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="done"
      />
      {problem && <InView on={problem}><ErrorNote error={problem} /></InView>}
      <Button type="submit" tone="danger" busy={isBusy} busyText="Deleting…">Delete everything</Button>
      <Button tone="plain" disabled={isBusy} onClick={onKeep}>Keep my data</Button>
    </form>
  );
}
