"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { ApiError, currentPerson } from "../request";
import { listenForInstall } from "./install";
import { isPhoneApp, watchPhone } from "./phone";
import { onPermission, permission, repair } from "./subscription";

const AGAIN_MS = 10_000;

/**
 * Mounted once, in the app layout. Registers the service worker early, so that asking for notifications can be the
 * first thing in a tap, and goes where a tapped notification points.
 */
export function ServiceWorkerSetup() {
  const router = useRouter();
  const path = usePathname();
  const isInside = path.startsWith("/app/");
  const isLive = path === "/app/live";
  // Null in a browser, which does not say when it changes.
  const onPhone = useSyncExternalStore(onPermission, () => (isPhoneApp() ? permission() : null), () => null);

  useEffect(() => {
    // Without a worker the app still works, only without notifications. Our Android app has its own way for those.
    if (!isPhoneApp()) navigator.serviceWorker?.register("/sw.js").catch(() => {});
  }, []);

  useEffect(() => listenForInstall(), []);
  useEffect(() => watchPhone(), []);

  // Only signed-in pages have somebody to save it for.
  useEffect(() => {
    if (!isInside || onPhone === "asking") return;
    let timer: ReturnType<typeof setTimeout>;
    let isOver = false;
    // Tried until it works, because until then a ring for the person before could still arrive.
    const start = () => void repair(currentPerson()).catch((error: unknown) => {
      if (!isOver && !(error instanceof ApiError && !error.retryable)) timer = setTimeout(start, AGAIN_MS);
    });
    start();
    return () => {
      isOver = true;
      clearTimeout(timer);
    };
  }, [isInside, onPhone]);

  useEffect(() => {
    if (!isInside || isLive) return;   // that page handles the message itself, because its address must not change
    const onMessage = ({ data }: MessageEvent) => {
      if (data?.type === "open" && typeof data.path === "string" && data.path.startsWith("/app/")) router.push(data.path);
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => navigator.serviceWorker?.removeEventListener("message", onMessage);
  }, [router, isInside, isLive]);

  return null;
}
