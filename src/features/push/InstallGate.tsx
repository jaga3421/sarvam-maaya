"use client";

import { type ReactNode, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { mustInstallFirst } from "./browser";

const never = () => () => {};

interface Props {
  /** From the server, by the browser's name: false when this cannot be an iPhone or iPad. */
  mayNeedInstall: boolean;
  /** All text comes from the server, because this script also reaches strangers. */
  card: ReactNode;
  continueText: string;
  children: ReactNode;
}

/** On an iPhone or iPad, first shows how to install the app: the installed one has its own sign-in. */
export function InstallGate({ mayNeedInstall, card, continueText, children }: Props) {
  const [goesOn, setGoesOn] = useState(false);
  // Only the browser knows whether the app is installed. Until then neither part shows, so nothing flashes.
  const needs = useSyncExternalStore(never, mustInstallFirst, () => null);
  if (!mayNeedInstall || goesOn || needs === false) return children;
  if (needs === null) return null;
  return (
    <>
      {card}
      <Button tone="plain" onClick={() => setGoesOn(true)}>{continueText}</Button>
    </>
  );
}
