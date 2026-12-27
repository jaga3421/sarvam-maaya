"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Sheet } from "@/components/ui/Sheet";
import type { CreateCall, HomeView } from "@/contracts/calls";
import type { Id } from "@/domain/types";
import { unlockSound } from "@/live/sound";
import { type Api, ApiError } from "../api";
import { CallsConsent } from "../consent/CallsConsent";
import { Notifications } from "../push/Notifications";
import { PhoneSteps } from "../push/PhoneSteps";
import { isReadyHere, onPermission, permission } from "../push/subscription";
import styles from "./home.module.css";
import { type Problem, problemOf } from "./useHome";
import { useApi } from "../useApi";

type Delay = CreateCall["delaySeconds"];
const LATER: { delay: Delay; text: string }[] = [
  { delay: 20, text: "Ring me in 20 seconds" }, { delay: 60, text: "In 1 minute" }, { delay: 120, text: "In 2 minutes" },
];
const LOOK_EVERY_MS = 1_000;
/** Before its time, how often the countdown asks whether the call still stands. */
const CHECK_EVERY_SECONDS = 3;
/** A ring that got lost starts 15 seconds late, when a page asks for it. */
const GIVE_UP_AFTER_SECONDS = 25;
const NOT_RINGING = "The coach is not ringing now. You can call again.";
const CALLED_OFF = "Your plan changed, so the coach will not ring now.";

export function CallCoach({ home, onChange }: { home: HomeView; onChange: () => void }) {
  const api = useApi();
  // Then it is about the workout that is done, and there is time to put the phone down.
  const isShort = home.shortCall !== undefined;
  // Read again whenever the phone changes its answer.
  useSyncExternalStore(onPermission, permission, () => null);
  const canRing = isReadyHere(home.pushReady);
  const [asking, setAsking] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [coming, setComing] = useState<{ callId: Id; ringsAt: number } | null>(null);
  // Once it rings, the countdown has done its work, also when the page saw the ring first.
  if (coming && home.activeCall) setComing(null);

  // A call about what was done goes straight to the ringing screen, with its sound, whoever sees the ring first.
  const router = useRouter();
  const asked = useRef<Id | null>(null);
  const { activeCall } = home;
  useEffect(() => {
    if (activeCall?.state !== "ringing" || activeCall.id !== asked.current) return;
    asked.current = null;
    router.push(`/app/live?call=${activeCall.id}`);
  }, [activeCall, router]);

  // The tapped button is often gone afterwards. Then the keyboard goes on in this section.
  const section = useRef<HTMLElement>(null);
  const wasUsed = useRef(false);
  useEffect(() => {
    if (wasUsed.current && document.activeElement === document.body) section.current?.focus({ preventScroll: true });
  }, [home.callsConsent, home.activeCall, coming, busy]);

  const call = async (delaySeconds: Delay, kind: CreateCall["kind"] = isShort ? "post_workout" : "pre_workout") => {
    // This tap also lets the ring make a sound.
    unlockSound();
    wasUsed.current = true;
    setChoosing(false);
    setBusy(true);
    setProblem(null);
    try {
      const { call: made } = await api.createCall({ kind, delaySeconds });
      asked.current = kind === "post_workout" ? made.id : null;
      setComing({ callId: made.id, ringsAt: Date.now() + delaySeconds * 1000 });
    } catch (error) {
      setProblem(problemOf(error));
      // Another page may have changed something, such as the consent.
      if (error instanceof ApiError && error.code !== "NETWORK" && error.code !== "TIMEOUT") onChange();
    }
    setBusy(false);
  };

  if (!home.next && !isShort) return null;
  if (!home.callsConsent) {
    return (
      <section ref={section} tabIndex={-1} className={styles.coach}>
        <Button onClick={() => setAsking(true)}>Let the coach call you</Button>
        <CallsConsent
          open={asking}
          onClose={() => setAsking(false)}
          onAnswer={(granted) => {
            wasUsed.current = true;
            setAsking(false);
            if (granted) onChange();
          }}
        />
      </section>
    );
  }

  return (
    <section ref={section} tabIndex={-1} className={styles.coach}>
      {coming ? (
        <Countdown
          key={coming.callId}
          {...coming}
          canLock={canRing}
          onRing={() => {
            setComing(null);
            onChange();
          }}
          onLost={(message) => {
            setComing(null);
            setProblem({ message, retryable: false });
            onChange();
          }}
        />
      ) : (
        <div className={styles.calls}>
          <Button busy={busy} busyText="Calling…" disabled={home.activeCall !== null} onClick={() => void call(isShort ? 5 : 0)}>{isShort ? "Ring me now" : "Call coach now"}</Button>
          <Button tone="plain" disabled={busy || home.activeCall !== null} onClick={() => setChoosing(true)}>Ring me later</Button>
          {home.canTell && <Button tone="plain" disabled={busy || home.activeCall !== null} onClick={() => void call(5, "post_workout")}>I have trained. Call me to save it</Button>}
        </div>
      )}
      {problem && <ErrorNote error={problem} />}
      {canRing ? <PhoneSteps /> : <Notifications onReady={onChange} />}

      <Sheet open={choosing} title="When should the coach ring?" onClose={() => setChoosing(false)}>
        {LATER.map(({ delay, text }) => <Button key={delay} tone="plain" onClick={() => void call(delay)}>{text}</Button>)}
      </Sheet>
    </section>
  );
}

interface CountdownProps { callId: Id; ringsAt: number; canLock: boolean; onRing: () => void; onLost: (message: string) => void }

/** Whether the call will not ring any more. Without an answer from the server it may still do so. */
async function isCalledOff(api: Api, callId: Id): Promise<boolean> {
  try {
    return !["scheduled", "ringing", "in_call"].includes((await api.getCall(callId)).call.state);
  } catch (error) {
    return error instanceof ApiError && error.code === "NOT_FOUND";
  }
}

function Countdown({ callId, ringsAt, canLock, onRing, onLost }: CountdownProps) {
  const api = useApi();
  const [left, setLeft] = useState(() => Math.ceil((ringsAt - Date.now()) / 1000));
  const [total] = useState(left);

  const look = useEffectEvent(async (isShown: () => boolean) => {
    const seconds = Math.ceil((ringsAt - Date.now()) / 1000);
    setLeft(seconds);
    if (seconds > 0 && seconds % CHECK_EVERY_SECONDS !== 0) return;
    const reply = await api.getActiveCall().catch(() => null);
    if (!isShown()) return;
    if (reply?.call) return onRing();
    const isOff = await isCalledOff(api, callId);
    if (!isShown()) return;
    if (isOff) onLost(CALLED_OFF);
    else if (seconds < -GIVE_UP_AFTER_SECONDS) onLost(NOT_RINGING);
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
