"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import type { CreateCall } from "@/contracts/calls";
import type { Id } from "@/domain/types";
import { unlockSound } from "@/live/sound";
import { type Api, ApiError } from "../api";
import { CallsConsent } from "../consent/CallsConsent";
import { useApi } from "../useApi";
import { type Problem, problemOf } from "./useHome";

const LOOK_EVERY_MS = 300;
const LOOKS = 15;

/** The call rings just after the server's answer. The page for it opens once it does, or after a few seconds anyway. */
async function untilItRings(api: Api, callId: Id): Promise<Id> {
  for (let look = 0; look < LOOKS; look++) {
    const active = await api.getActiveCall().catch(() => null);
    if (active?.call) return active.call.id;
    await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
  }
  return callId;
}

interface Props {
  kind: CreateCall["kind"];
  hasConsent: boolean;
  /** Something is not as the page thinks, such as the consent. */
  onChange: () => void;
  children: ReactNode;
}

/** Rings at once. Asks for the consent first when there is none, and goes on by itself after a yes. */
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
      router.push(`/app/live?call=${await untilItRings(api, made.id)}`);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null;
      const active = code === "CALL_BUSY" ? await api.getActiveCall().catch(() => null) : null;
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
          // This tap also lets the ring make a sound.
          unlockSound();
          if (hasConsent) void call();
          else setAsking(true);
        }}
      >
        {children}
      </Button>
      {problem && <ErrorNote error={problem} />}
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
