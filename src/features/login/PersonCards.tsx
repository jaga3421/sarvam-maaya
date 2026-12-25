"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { announce } from "@/components/ui/Status";
import type { PersonaId } from "@/domain/types";
import { ApiError } from "../request";
import { signIn } from "./api";
import styles from "./login.module.css";

interface Props {
  /** All text comes from the server, because this script also reaches strangers. */
  cards: { id: PersonaId; title: string; text: string }[];
  busyText: string;
}

export function PersonCards({ cards, busyText }: Props) {
  const router = useRouter();
  const [chosen, setChosen] = useState<PersonaId | null>(null);
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null);
  const [opening, startOpening] = useTransition();
  const [sending, setSending] = useState(false);
  const busy = sending || opening;

  const choose = async (persona: PersonaId) => {
    setChosen(persona);
    setError(null);
    setSending(true);
    announce(busyText);
    try {
      const { next } = await signIn.start({ persona });
      startOpening(() => router.replace(next));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason : { message: "Something went wrong. Try again.", retryable: true });
    } finally {
      setSending(false);
    }
  };

  return (
    <>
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
      {error && <ErrorNote error={error} onRetry={chosen ? () => choose(chosen) : undefined} />}
    </>
  );
}
