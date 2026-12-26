"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { ApiError } from "../request";
import { goToGoogle, type SignInWays } from "./supabase";

interface Props {
  ways: SignInWays;
  /** All text comes from the server, because this script also reaches strangers. */
  text: string;
  busyText: string;
}

export function GoogleButton({ ways, text, busyText }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  // "Back" from Google can bring this page back as it was, with the button still busy.
  useEffect(() => {
    const wake = (event: PageTransitionEvent) => event.persisted && setBusy(false);
    window.addEventListener("pageshow", wake);
    return () => window.removeEventListener("pageshow", wake);
  }, []);

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await goToGoogle(ways);   // stays busy until the page is gone
    } catch (reason) {
      setBusy(false);
      setError(reason instanceof ApiError ? reason : new ApiError(0, "NETWORK", "Sign-in did not finish. Try again.", true));
    }
  };

  return (
    <>
      {error && <ErrorNote error={error} />}
      <Button busy={busy} busyText={busyText} onClick={() => void go()}>{text}</Button>
    </>
  );
}
