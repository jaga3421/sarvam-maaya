"use client";

import { createContext, type ReactNode, useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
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

const Hold = createContext<(isHeld: boolean) => void>(() => {});

/**
 * Keeps the sheet around this component open while a change is being saved. The message about a failed one is
 * inside the sheet, so without this nobody would see it.
 */
export function useKeepSheetOpen(isSaving: boolean): void {
  const hold = useContext(Hold);
  // Not useEffect: that would leave a moment after the tap in which the sheet can still close.
  useLayoutEffect(() => {
    if (!isSaving) return;
    hold(true);
    return () => hold(false);
  }, [isSaving, hold]);
}

/** Opens from the bottom over the page. The page behind cannot be reached until it closes. */
export function Sheet({ open, title, onClose, keepHistory = false, children }: Props) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [isHeld, setHeld] = useState(false);
  const tryToClose = () => {
    if (!isHeld) onClose();
  };
  const onBack = useEffectEvent(() => {
    if (window.history.state?.sheet === id) return;
    if (!isHeld) return onClose();
    // Back has used up the entry of this sheet. It gets a new one.
    window.history.pushState({ ...window.history.state, sheet: id }, "");
  });

  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    element?.showModal();
    if (keepHistory) return () => element?.close();
    // One history entry for the open sheet, so that Back closes it and stays on the page.
    if (window.history.state?.sheet !== id) window.history.pushState({ ...window.history.state, sheet: id }, "");
    const back = () => onBack();
    window.addEventListener("popstate", back);
    return () => {
      window.removeEventListener("popstate", back);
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
        // A file chooser inside that is closed without a file says the same.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        tryToClose();
      }}
      // While a change is saved, Escape must not even reach the browser, which may close a dialog without asking.
      onKeyDown={(event) => {
        if (isHeld && event.key === "Escape") event.preventDefault();
      }}
      // The browser closed it without asking, for example by the back gesture on Android.
      onClose={() => {
        if (!open || dialog.current?.open) return;
        if (isHeld) dialog.current?.showModal();
        else onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) tryToClose();
      }}
    >
      <div className={styles.sheetBody}>
        <div className={styles.sheetTop}>
          <h2 id={`${id}-title`}>{title}</h2>
          <button type="button" className={styles.close} aria-label="Close" disabled={isHeld} onClick={tryToClose}>
            <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <Hold value={setHeld}>{children}</Hold>
      </div>
    </dialog>
  );
}
