"use client";

import { useEffect, useState } from "react";
import { CheckField } from "@/components/ui/CheckField";
import { api } from "../api";
import { problemOf } from "../home/useHome";
import { onPermission, savePermission, STOPPED } from "./permission";

/** Turns the permission for reading from photos on and off. For Settings. */
export function PhotoSwitch() {
  const [isOn, setOn] = useState<boolean | null>(null);
  const [isSaving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasStopped, setStopped] = useState(false);

  useEffect(() => {
    let isShown = true;
    api.getProfile().then(
      ({ consents }) => isShown && setOn(consents.documents?.granted ?? false),
      (reason) => isShown && setError(problemOf(reason).message),
    );
    return () => void (isShown = false);
  }, []);

  // The consent can be given beside it, with the first photo.
  useEffect(() => onPermission(setOn), []);

  const save = async (granted: boolean) => {
    if (isSaving) return;
    setSaving(true);
    setError(null);
    setOn(granted);
    setStopped(false);
    try {
      await savePermission(granted, () => setStopped(true));
    } catch (reason) {
      setOn(!granted);
      setError(problemOf(reason).message);
    }
    setSaving(false);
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
