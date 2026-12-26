"use client";

import { useEffect, useRef, useState } from "react";
import { CheckField } from "@/components/ui/CheckField";
import { api } from "../api";
import { problemOf } from "../home/useHome";
import { onPermission, savePermission, STOPPED } from "./permission";

/** Turns the permission for reading from photos on and off. For Settings. */
export function PhotoSwitch() {
  const [isOn, setOn] = useState<boolean | null>(null);
  /** What the server has, as far as this page knows. */
  const saved = useRef(false);
  /** The answer that is being saved. A tap that gives another one always counts, above all one that takes it back. */
  const wanted = useRef<boolean | null>(null);
  const latest = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [hasStopped, setStopped] = useState(false);

  useEffect(() => {
    let isShown = true;
    api.getProfile().then(
      ({ consents }) => {
        if (!isShown) return;
        saved.current = consents.documents?.granted ?? false;
        setOn(saved.current);
      },
      (reason) => isShown && setError(problemOf(reason).message),
    );
    return () => void (isShown = false);
  }, []);

  // The consent can be given beside it, with the first photo.
  useEffect(() => onPermission((granted) => {
    if (granted) saved.current = true;   // told when it is saved, but taking it back is told at the tap
    setOn(granted);
  }), []);

  const save = async (granted: boolean) => {
    if (granted === wanted.current) return;
    wanted.current = granted;
    const number = ++latest.current;
    setError(null);
    setOn(granted);
    setStopped(false);
    try {
      await savePermission(granted, () => setStopped(true));
      saved.current = granted;
    } catch (reason) {
      if (number === latest.current) {
        setOn(saved.current);
        setError(problemOf(reason).message);
      }
    }
    if (number === latest.current) wanted.current = null;
  };

  if (isOn === null) return <p role="status">{error}</p>;
  return (
    <>
      <CheckField label="Read numbers and plans from my photos, with Sarvam AI" checked={isOn} error={error} onChange={(granted) => void save(granted)} />
      {/* The part that was stopped can be far up the page. It has told a screen reader already. */}
      {hasStopped && <p aria-hidden="true">{STOPPED}</p>}
    </>
  );
}
