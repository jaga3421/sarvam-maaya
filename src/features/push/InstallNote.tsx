"use client";

import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { deviceKind, isInsideOtherApp, isInstalled } from "./browser";
import { useInstall } from "./install";
import styles from "./push.module.css";

const LATER = "maaya.install.later";
const never = () => () => {};

function wasPutOff(): boolean {
  try {
    return localStorage.getItem(LATER) === "1";
  } catch {
    return false;
  }
}

type Way = "other-app" | "offer" | "iphone" | "menu" | null;
function wayToInstall(hasOffer: boolean): Way {
  if (isInstalled()) return null;
  if (isInsideOtherApp()) return "other-app";
  if (hasOffer) return "offer";
  const kind = deviceKind();
  return kind === "iPhone" || kind === "iPad" ? "iphone" : kind === "Android" ? "menu" : null;
}

/** Opens this site in Chrome from inside another app on Android. */
const inChrome = (): string => `intent://${window.location.host}/app/home#Intent;scheme=https;package=com.android.chrome;end`;

/**
 * How to install the app from where the person is now. On home it can be put off, and it leaves out the way through the
 * browser's menu, which is also there when the app is installed already. Settings always has it.
 */
export function InstallNote({ canPutOff = false }: { canPutOff?: boolean }) {
  const install = useInstall();
  const isBrowser = useSyncExternalStore(never, () => true, () => false);
  const [isOff, setOff] = useState(false);
  if (!isBrowser) return null;
  const way = wayToInstall(install !== null);
  if (!way || (canPutOff && (isOff || way === "menu" || wasPutOff()))) return null;

  const putOff = () => {
    setOff(true);
    try {
      localStorage.setItem(LATER, "1");
    } catch { /* then it is only off on this page */ }
  };
  return (
    <section className={styles.install} aria-label="Install Maaya">
      {way === "other-app" && (
        <>
          <p>This page is open inside another app, which cannot install Maaya.</p>
          {deviceKind() === "Android"
            ? <a className={styles.open} href={inChrome()}>Open in Chrome</a>
            : <p>Open its menu and choose “Open in Safari” or “Open in browser”.</p>}
        </>
      )}
      {way === "offer" && (
        <>
          <p>Put Maaya beside your other apps.</p>
          <Button onClick={() => void install?.()}>Install Maaya</Button>
        </>
      )}
      {way === "iphone" && <p>To install Maaya, tap the Share button, choose “Add to Home Screen”, and open Maaya from its icon.</p>}
      {way === "menu" && <p>To install Maaya, open the menu of your browser and choose “Install app” or “Add to Home screen”.</p>}
      {canPutOff && <Button tone="quiet" onClick={putOff}>Not now</Button>}
    </section>
  );
}
