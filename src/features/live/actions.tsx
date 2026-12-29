"use client";

import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import type { CreateCall } from "@/contracts/calls";
import { unlockSound } from "@/live/sound";
import { problemOf, type Problem } from "../home/useHome";
import styles from "./live.module.css";
import { pickUp } from "./picked-up";
import { useApi } from "../useApi";

/** A lost ring starts 15 seconds late. After this long there is none. */
const GIVE_UP_MS = 25_000;

interface CallCoachProps {
  kind: CreateCall["kind"]; children: ReactNode;
  /** Calls without a tap on this button, because another tap has asked for it. */
  isAsked?: boolean;
}

/** Asks for a call now. The page looks for the call by itself, and it connects at once. */
export function CallCoach({ kind, children, isAsked = false }: CallCoachProps) {
  const api = useApi();
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const call = async () => {
    // This tap also lets the call make a sound.
    unlockSound();
    setBusy(true);
    setProblem(null);
    try {
      const { call: made } = await api.createCall({ kind, delaySeconds: 0 });
      // The person has asked for it, so it needs no answer.
      pickUp(made.id);
      // The ring replaces this button. If it is still here then, the ring never came.
      setTimeout(() => {
        setBusy(false);
        setProblem({ message: "Maaya is not ringing now. You can call again.", retryable: false });
      }, GIVE_UP_MS);
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  };
  const callAtOnce = useEffectEvent(() => void call());
  useEffect(() => {
    if (!isAsked) return;
    const soon = setTimeout(callAtOnce, 0);
    return () => clearTimeout(soon);
  }, [isAsked]);
  return (
    <>
      {problem && <ErrorNote error={problem} />}
      <Button busy={isBusy} busyText="Calling…" onClick={() => void call()}>
        {children}
      </Button>
    </>
  );
}

/** The only way out of /app/live. A plain link, so that the whole page and its microphone go away. */
export function GoHome({ isMain = false }: { isMain?: boolean }) {
  return (
    // oxlint-disable-next-line next/no-html-link-for-pages -- on purpose, see above
    <a href="/app/home" className={isMain ? `${styles.home} ${styles.main}` : styles.home}>
      Home
    </a>
  );
}
