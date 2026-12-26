"use client";

import { useRef, useSyncExternalStore } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { closeUnsaved, hasDropped, hasUnsaved, onUnsaved } from "./person";
import styles from "./unsaved.module.css";

interface Props {
  /** From the page, because the script of the sign-in page also reaches strangers. */
  text: string;
  /** On the sign-in page also for what is still kept here. After sign-in that is on its way, and ReportNote speaks for it. */
  isOutside?: boolean;
}

/** Says that a report was not saved, until somebody closes it. */
export function UnsavedNote({ text, isOutside = false }: Props) {
  const isShown = useSyncExternalStore(onUnsaved, isOutside ? hasUnsaved : hasDropped, () => false);
  const place = useRef<HTMLDivElement>(null);
  const close = () => {
    closeUnsaved();
    place.current?.focus({ preventScroll: true });
  };
  return (
    <div ref={place} tabIndex={-1} role="status" className={styles.unsaved}>
      {isShown && (
        <Banner tone="warn">
          <p>{text}</p>
          <Button tone="quiet" className={styles.close} onClick={close}>Close</Button>
        </Banner>
      )}
    </div>
  );
}
