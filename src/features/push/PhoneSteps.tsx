"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { allowPhone, askPhone, isPhoneApp, onPhoneState, phoneState } from "./phone";
import styles from "./push.module.css";

/**
 * What our Android app still needs besides notifications, one step at a time: the microphone, which nobody can allow on a
 * locked phone later, and the permission to fill the locked screen. Without the second one a call still rings, as a
 * notification with Answer and Decline. `hasTip` adds what helps when the phone itself holds calls back.
 */
export function PhoneSteps({ hasTip = false }: { hasTip?: boolean }) {
  const state = useSyncExternalStore(onPhoneState, phoneState, () => null);
  if (!isPhoneApp() || !state?.canRing || state.notifications !== "granted") return null;
  if (state.microphone !== "granted") {
    const isBlocked = state.microphone === "denied";
    return (
      <div className={styles.off}>
        <p>The coach cannot hear you yet. Allow the microphone, so that you can answer on a locked phone.</p>
        <Button tone="plain" onClick={() => void (isBlocked ? askPhone("openSettings", { what: "microphone" }) : allowPhone())}>
          {isBlocked ? "Allow it in the phone’s settings" : "Allow the microphone"}
        </Button>
      </div>
    );
  }
  if (state.fullScreen) {
    return hasTip && (
      <div className={styles.off}>
        <p>If calls do not come while the phone is locked, let Maaya use the battery without limits.</p>
        <Button tone="plain" onClick={() => void askPhone("openSettings", { what: "battery" })}>Open the app’s settings</Button>
      </div>
    );
  }
  return (
    <div className={styles.off}>
      <p>A call shows only as a small notification now. Allow full-screen notifications, so that it fills the locked screen.</p>
      <Button tone="plain" onClick={() => void askPhone("openSettings", { what: "fullScreen" })}>Allow full-screen calls</Button>
    </div>
  );
}
