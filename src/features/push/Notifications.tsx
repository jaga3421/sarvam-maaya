"use client";

import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { announce } from "@/components/ui/Status";
import { useApi } from "../useApi";
import { deviceKind, mustInstallFirst } from "./browser";
import { askPhone, isPhoneApp } from "./phone";
import { askPermission, onPermission, permission, subscribe } from "./subscription";
import styles from "./push.module.css";

export const ONLY_WHILE_OPEN = "Notifications are off, so the coach can only ring while the app is open.";

/** Asks, and subscribes after a yes. Call it first thing in the tap. Tells whether this device can ring now. */
export async function turnOn(person: string | null): Promise<boolean> {
  const answer = askPermission();
  if ((await answer) !== "granted") return false;
  try {
    await subscribe(person);
    return true;
  } catch {
    return false;
  }
}

/** Says that the coach cannot ring a locked phone yet, and what to do about it. */
export function Notifications({ onReady }: { onReady: () => void }) {
  const { owner } = useApi();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const state = useSyncExternalStore(onPermission, permission, () => null);

  const start = async () => {
    setBusy(true);
    setFailed(false);
    const isOn = await turnOn(owner);
    setBusy(false);
    if (isOn) {
      announce("Notifications are on.");
      onReady();
    } else setFailed(permission() === "granted");
  };

  // Already allowed, for example by the person before: then there is nothing to ask.
  const connect = useEffectEvent(() => {
    // Not while the button does the same.
    if (!busy && permission() === "granted") subscribe(owner).then(onReady, () => setFailed(true));
  });
  useEffect(() => connect(), [state]);

  if (state === null || state === "asking") return null;
  return (
    <div className={styles.off}>
      <p>The coach can only ring while the app is open.</p>
      {state === "denied" && (isPhoneApp() ? (
        <>
          <p>Notifications are blocked.</p>
          <Button tone="plain" onClick={() => void askPhone("openSettings", { what: "notifications" })}>Allow them in the phone’s settings</Button>
        </>
      ) : <p>{howToAllow()}</p>)}
      {state === "unsupported" && mustInstallFirst() && (
        <p>To be called on a locked phone, tap the Share button, choose “Add to Home Screen”, and open Maaya from its icon.</p>
      )}
      <div role="alert">{failed && <p>That did not work. Check your internet and try again.</p>}</div>
      {(state === "default" || state === "granted") && (
        <Button tone="plain" busy={busy} busyText="Turning on…" onClick={start}>Turn on notifications</Button>
      )}
    </div>
  );
}

/** The browser does not ask again, and may never have asked. So the way leads through the settings. */
function howToAllow(): string {
  const kind = deviceKind();
  if (kind === "iPhone" || kind === "iPad") return "Notifications are blocked. To allow them, open Settings, Notifications, Maaya.";
  return "Notifications are blocked. To allow them, tap the icon beside the address, then open this page again.";
}
