"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import type { CreateCall } from "@/contracts/calls";
import { unlockSound } from "@/live/sound";
import { ApiError } from "../api";
import { CallsConsent } from "../consent/CallsConsent";
import { pickUp } from "../live/picked-up";
import { useApi } from "../useApi";
import { untilItRings, within } from "./until-it-rings";
import { type Problem, problemOf } from "./useHome";

interface Props {
  kind: CreateCall["kind"];
  hasConsent: boolean;
  /** Something is not as the page thinks, such as the consent. */
  onChange: () => void;
  children: ReactNode;
}

/** Calls at once, and this tap also answers. Asks for the consent first when there is none, and goes on by itself after a yes. */
export function TalkNow({ kind, hasConsent, onChange, children }: Props) {
  const api = useApi();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const call = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const { call: made } = await api.createCall({ kind, delaySeconds: 0 });
      const id = await untilItRings(() => api.getActiveCall(), made.id);
      // Only the call that was asked for. Another one that rings now is for the person to answer.
      if (id === made.id) pickUp(id);
      router.push(`/app/live?call=${id}`);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null;
      const active = code === "CALL_BUSY" ? await within(api.getActiveCall()).catch(() => null) : null;
      if (active?.call) return router.push(`/app/live?call=${active.call.id}`);
      setBusy(false);
      // Taken back on another page.
      if (code === "CONSENT_NEEDED") setAsking(true);
      else setProblem(problemOf(error));
      if (code !== "NETWORK" && code !== "TIMEOUT") onChange();
    }
  };

  return (
    <>
      <Button
        data-tour={kind === "pre_workout" ? "talk-now" : undefined}
        busy={busy}
        busyText="Calling…"
        onClick={() => {
          // This tap also lets the call make a sound.
          unlockSound();
          if (hasConsent) void call();
          else setAsking(true);
        }}
      >
        {children}
      </Button>
      {problem && <ErrorNote error={problem} onRetry={() => void call()} />}
      <CallsConsent
        open={asking}
        onClose={() => setAsking(false)}
        onAnswer={(granted) => {
          setAsking(false);
          if (granted) void call();
        }}
      />
    </>
  );
}
