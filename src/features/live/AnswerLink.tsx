"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Id } from "@/domain/types";
import { unlockSound } from "@/live/sound";
import { pickUp } from "./picked-up";

/** Opens the page of a call that rings, and answers it with the same tap. */
export function AnswerLink({ callId, className, children }: { callId: Id; className?: string; children: ReactNode }) {
  return (
    <Link
      href={`/app/live?call=${callId}`}
      className={className}
      onClick={() => {
        // The sound of the call needs this tap.
        unlockSound();
        pickUp(callId);
      }}
    >
      {children}
    </Link>
  );
}
