import { useEffect } from "react";

/** Keeps the screen on. A refusal, such as with a low battery, changes nothing else. */
export function useWakeLock(isOn: boolean): void {
  useEffect(() => {
    if (!isOn || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let isDone = false;
    // The browser takes the lock away whenever the page is hidden.
    const take = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (isDone) await lock.release();
      } catch {
        // Not possible now.
      }
    };
    void take();
    document.addEventListener("visibilitychange", take);
    return () => {
      isDone = true;
      document.removeEventListener("visibilitychange", take);
      void lock?.release().catch(() => {});
    };
  }, [isOn]);
}
