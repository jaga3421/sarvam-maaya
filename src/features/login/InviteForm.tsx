"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { ApiError } from "../request";
import { signIn } from "./api";
import styles from "./login.module.css";

export function InviteForm() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [opening, startOpening] = useTransition();

  const fail = (message: string) => {
    setError(message);
    input.current?.focus();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const code = input.current?.value.trim();
    if (!code) return fail("Enter your invite code.");
    setError(null);
    setSending(true);
    try {
      await signIn.sendInvite({ code });
      // The server now renders the next part of this page. The button stays busy until it is here.
      startOpening(() => router.refresh());
    } catch (reason) {
      fail(reason instanceof ApiError ? reason.message : "Something went wrong. Try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    // The method matters only before the script has loaded: it keeps the code out of the address.
    <form className={styles.form} method="post" onSubmit={submit} noValidate>
      <h1>Maaya is in private testing.</h1>
      <Field
        ref={input}
        label="Invite code"
        name="code"
        error={error}
        maxLength={100}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
      />
      <Button type="submit" busy={sending || opening} busyText="Checking…">
        Continue
      </Button>
    </form>
  );
}
