import { useSyncExternalStore } from "react";
import { isInstalled } from "./browser";

// Chrome on Android and on computers offers once, soon after the page has loaded, to install the app. Kept here until
// settings shows its button.

interface InstallEvent extends Event { prompt: () => Promise<{ outcome: "accepted" | "dismissed" }> }

let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
function setOffer(next: InstallEvent | null): void {
  offer = next;
  listeners.forEach((listener) => listener());
}

/** Mounted with the app layout. Gives the function that stops it. */
export function listenForInstall(): () => void {
  const onOffer = (event: Event) => {
    event.preventDefault();   // or the browser shows its own bar
    setOffer(event as InstallEvent);
  };
  const onInstalled = () => setOffer(null);
  window.addEventListener("beforeinstallprompt", onOffer);
  window.addEventListener("appinstalled", onInstalled);
  return () => {
    window.removeEventListener("beforeinstallprompt", onOffer);
    window.removeEventListener("appinstalled", onInstalled);
  };
}

/** Asks the browser to install the app, or null when it does not offer that. An offer can be used once. */
export function useInstall(): (() => Promise<void>) | null {
  const current = useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, () => offer, () => null);
  if (!current || isInstalled()) return null;
  return async () => {
    setOffer(null);
    await current.prompt();
  };
}
