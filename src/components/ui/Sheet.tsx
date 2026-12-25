"use client";

import { type ReactNode, useEffect, useEffectEvent, useId, useRef } from "react";
import styles from "./ui.module.css";

interface Props {
  open: boolean;
  title: string;
  /** Called for Back, Escape, a tap outside and the close button. Set `open` to false here. */
  onClose: () => void;
  /** Leaves the browser history alone, for pages whose address must never change. Back then leaves the page. */
  keepHistory?: boolean;
  children: ReactNode;
}

/** Opens from the bottom over the page. The page behind cannot be reached until it closes. */
export function Sheet({ open, title, onClose, keepHistory = false, children }: Props) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useEffectEvent(onClose);

  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    element?.showModal();
    if (keepHistory) return () => element?.close();
    // One history entry for the open sheet, so that Back closes it and stays on the page.
    if (window.history.state?.sheet !== id) window.history.pushState({ ...window.history.state, sheet: id }, "");
    const onBack = () => {
      if (window.history.state?.sheet !== id) close();
    };
    window.addEventListener("popstate", onBack);
    return () => {
      window.removeEventListener("popstate", onBack);
      element?.close();
    };
  }, [open, id, keepHistory]);

  // Closed in any other way: take the extra history entry away again.
  useEffect(() => {
    if (!open && window.history.state?.sheet === id) window.history.back();
  }, [open, id]);

  return (
    <dialog
      ref={dialog}
      className={styles.sheet}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.sheetBody}>
        <div className={styles.sheetTop}>
          <h2 id={`${id}-title`}>{title}</h2>
          <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>
            <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
