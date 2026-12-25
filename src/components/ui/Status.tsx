"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import styles from "./ui.module.css";

const EVENT = "maaya:status";
const SHOWN_MS = 5_000;

/** Shows a short message at the top of any product page and reads it out, such as "Saved". */
export function announce(message: string): void {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: message }));
}

function watchConnection(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** Mounted once, in the app layout. */
export function Status() {
  const [message, setMessage] = useState("");
  const online = useSyncExternalStore(watchConnection, () => navigator.onLine, () => true);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const onMessage = (event: Event) => {
      setMessage((event as CustomEvent<string>).detail);
      clearTimeout(timer);
      timer = setTimeout(() => setMessage(""), SHOWN_MS);
    };
    window.addEventListener(EVENT, onMessage);
    return () => {
      window.removeEventListener(EVENT, onMessage);
      clearTimeout(timer);
    };
  }, []);

  const text = online ? message : "You are offline. We will try again when you are back.";
  return (
    <div role="status" aria-live="polite" className={online ? styles.status : `${styles.status} ${styles.lasting}`}>
      {text && <p>{text}</p>}
    </div>
  );
}
