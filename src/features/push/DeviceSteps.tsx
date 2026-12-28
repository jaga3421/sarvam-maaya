"use client";

import { type ReactNode, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { useMicrophone } from "./microphone";
import { Notifications } from "./Notifications";
import { askPhone, isPhoneApp, onPhoneState, phoneState } from "./phone";
import styles from "./push.module.css";

/** All that this device needs so that a call rings, fills the screen and hears the person. Shown once calls are allowed. */
export function DeviceSteps() {
  const [canRing, setCanRing] = useState(false);
  const { state: microphone, ask } = useMicrophone();
  const [isAsking, setAsking] = useState(false);
  const phone = useSyncExternalStore(onPhoneState, phoneState, () => null);

  const allow = async () => {
    setAsking(true);
    await ask();
    setAsking(false);
  };
  return (
    <ul className={styles.steps}>
      <Step title="Ringing" done={canRing ? "Maaya can ring this device." : null}><Notifications onReady={() => setCanRing(true)} /></Step>
      <Step title="Microphone" done={microphone === "granted" ? "Maaya can hear you in a call." : null}>
        {microphone === "default" && (
          <>
            <p>So that you can talk with her. It is on only in a call, or when you tap to speak.</p>
            <Button tone="plain" busy={isAsking} busyText="Asking…" onClick={() => void allow()}>Allow the microphone</Button>
          </>
        )}
        {microphone === "denied" && (isPhoneApp() ? (
          <>
            <p>The microphone is blocked.</p>
            <Button tone="plain" onClick={() => void askPhone("openSettings", { what: "microphone" })}>Allow it in the phone’s settings</Button>
          </>
        ) : <p>The microphone is blocked. To allow it, tap the icon beside the address. Until then you can tap your answers.</p>)}
        {microphone === "missing" && <p>There is no microphone here. You can tap your answers in a call.</p>}
      </Step>
      {phone?.canRing && (
        <Step title="Full screen" done={phone.fullScreen ? "A call fills the locked screen." : null}>
          <p>Without this, a call shows only as a small notification.</p>
          <Button tone="plain" onClick={() => void askPhone("openSettings", { what: "fullScreen" })}>Allow full-screen calls</Button>
        </Step>
      )}
    </ul>
  );
}

function Step({ title, done, children }: { title: string; /** What works now. Null while something is missing. */ done: string | null; children: ReactNode }) {
  return (
    <li data-done={done !== null}>
      <h3>{title}</h3>
      {done === null ? children : <p>{done}</p>}
    </li>
  );
}
