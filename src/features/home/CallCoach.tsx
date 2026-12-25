"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Sheet } from "@/components/ui/Sheet";
import type { CreateCall, HomeView } from "@/contracts/calls";
import { api, ApiError } from "../api";
import { CallsConsent } from "../consent/CallsConsent";
import { Notifications } from "../push/Notifications";
import styles from "./home.module.css";
import { type Problem, problemOf } from "./useHome";

type Delay = CreateCall["delaySeconds"];
const LATER: { delay: Delay; text: string }[] = [
  { delay: 20, text: "Ring me in 20 seconds" }, { delay: 60, text: "In 1 minute" }, { delay: 120, text: "In 2 minutes" },
];
const LOOK_EVERY_MS = 1_000;
/** A ring that got lost starts 15 seconds late, when a page asks for it. */
const GIVE_UP_AFTER_SECONDS = 25;

export function CallCoach({ home, onChange }: { home: HomeView; onChange: () => void }) {
  const [asking, setAsking] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [ringsAt, setRingsAt] = useState<number | null>(null);

  const call = async (delaySeconds: Delay) => {
    setChoosing(false);
    setBusy(true);
    setProblem(null);
    try {
      await api.createCall({ kind: "pre_workout", delaySeconds });
      setRingsAt(Date.now() + delaySeconds * 1000);
    } catch (error) {
      setProblem(problemOf(error));
      // Another page may have changed something, such as the consent.
      if (error instanceof ApiError && error.code !== "NETWORK" && error.code !== "TIMEOUT") onChange();
    }
    setBusy(false);
  };

  if (!home.next) return null;
  if (!home.callsConsent) {
    return (
      <section className={styles.coach}>
        <Button onClick={() => setAsking(true)}>Let the coach call you</Button>
        <CallsConsent
          open={asking}
          onClose={() => setAsking(false)}
          onAnswer={(granted) => {
            setAsking(false);
            if (granted) onChange();
          }}
        />
      </section>
    );
  }

  return (
    <section className={styles.coach}>
      {ringsAt !== null && !home.activeCall ? (
        <Countdown
          ringsAt={ringsAt}
          canLock={home.pushReady}
          onRing={() => {
            setRingsAt(null);
            onChange();
          }}
          onLost={() => {
            setRingsAt(null);
            setProblem({ message: "The coach is not ringing now. You can call again.", retryable: false });
          }}
        />
      ) : (
        <div className={styles.calls}>
          <Button busy={busy} busyText="Calling…" disabled={home.activeCall !== null} onClick={() => void call(0)}>Call coach now</Button>
          <Button tone="plain" disabled={busy || home.activeCall !== null} onClick={() => setChoosing(true)}>Ring me later</Button>
        </div>
      )}
      {problem && <ErrorNote error={problem} />}
      {!home.pushReady && <Notifications onReady={onChange} />}

      <Sheet open={choosing} title="When should the coach ring?" onClose={() => setChoosing(false)}>
        {LATER.map(({ delay, text }) => <Button key={delay} tone="plain" onClick={() => void call(delay)}>{text}</Button>)}
      </Sheet>
    </section>
  );
}

interface CountdownProps { ringsAt: number; canLock: boolean; onRing: () => void; onLost: () => void }

function Countdown({ ringsAt, canLock, onRing, onLost }: CountdownProps) {
  const [left, setLeft] = useState(() => Math.ceil((ringsAt - Date.now()) / 1000));
  const [total] = useState(left);

  const look = useEffectEvent(async (isShown: () => boolean) => {
    const seconds = Math.ceil((ringsAt - Date.now()) / 1000);
    setLeft(seconds);
    if (seconds > 0) return;
    const reply = await api.getActiveCall().catch(() => null);
    if (!isShown()) return;
    if (reply?.call) onRing();
    else if (seconds < -GIVE_UP_AFTER_SECONDS) onLost();
  });
  useEffect(() => {
    let isShown = true;
    let timer: ReturnType<typeof setTimeout>;
    // One look after the other, so slow answers do not pile up.
    const next = async () => {
      await look(() => isShown);
      if (isShown) timer = setTimeout(next, LOOK_EVERY_MS);
    };
    timer = setTimeout(next, LOOK_EVERY_MS / 4);
    return () => {
      isShown = false;
      clearTimeout(timer);
    };
  }, []);

  const place = canLock ? "You can lock your phone." : "Keep this page open.";
  return (
    <div className={styles.countdown}>
      {/* Read out once. The number that changes every second is only for the eyes. */}
      <p role="status">{total > 0 ? `Ringing in ${total === 60 ? "1 minute" : total === 120 ? "2 minutes" : `${total} seconds`}. ${place}` : "Ringing…"}</p>
      {left > 0 && <b aria-hidden="true">{left}</b>}
    </div>
  );
}
