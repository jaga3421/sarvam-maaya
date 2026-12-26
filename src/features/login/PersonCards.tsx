"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { announce } from "@/components/ui/Status";
import type { SignInWays } from "@/contracts/session";
import type { PersonaId } from "@/domain/types";
import { forgetPerson, markLeftovers } from "../person";
import { ApiError } from "../request";
import { signIn } from "./api";
import styles from "./login.module.css";

interface Props {
  /** All text comes from the server, because this script also reaches strangers. */
  cards: { id: PersonaId; title: string; text: string }[];
  busyText: string;
  /** Null when our own server makes the session. */
  ways: SignInWays | null;
}

export function PersonCards({ cards, busyText, ways }: Props) {
  const router = useRouter();
  const [chosen, setChosen] = useState<PersonaId | null>(null);
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null);
  const [opening, startOpening] = useTransition();
  const [sending, setSending] = useState(false);
  const busy = sending || opening;
  const note = useRef<HTMLDivElement>(null);
  // The next page is there, so nothing is being set up any more.
  useEffect(() => () => announce(""), []);

  const choose = async (persona: PersonaId) => {
    setChosen(persona);
    setError(null);
    setSending(true);
    announce(busyText);
    try {
      const { next } = await signIn.start({ persona }, ways);
      // Other tabs may still be sending something for the person before.
      forgetPerson();
      markLeftovers();
      // Loaded only now, because a stranger must not get that script. Nothing waits for it: with the mark, the first page
      // that reads the old progress drops it.
      void import("../workout/storage").then(({ dropLeftovers }) => dropLeftovers(), () => {});
      startOpening(() => router.replace(next));
      setSending(false);
    } catch (reason) {
      announce("");
      flushSync(() => {
        setSending(false);
        setError(reason instanceof ApiError ? reason : { message: "Something went wrong. Try again.", retryable: true });
      });
      // The tapped card may be far below the message.
      note.current?.scrollIntoView({ block: "center" });
      note.current?.focus({ preventScroll: true });
    }
  };

  return (
    <>
      {error && (
        <div ref={note} tabIndex={-1} className={styles.note}>
          <ErrorNote error={error} onRetry={chosen ? () => choose(chosen) : undefined} />
        </div>
      )}
      <ul className={styles.people}>
        {cards.map(({ id, title, text }) => {
          const isStarting = busy && chosen === id;
          return (
            <li key={id}>
              <button type="button" className={styles.person} disabled={busy} aria-busy={isStarting || undefined} onClick={() => choose(id)}>
                <strong>{title}</strong>
                <span>{isStarting ? busyText : text}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
