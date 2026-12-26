"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { flushSync } from "react-dom";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { ChipGroup } from "@/components/ui/ChipGroup";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { InView } from "@/components/ui/InView";
import type { AccountRequest, SignInWays } from "@/contracts/session";
import { ApiError } from "../request";
import { signIn } from "./api";
import { AccountFields, type AccountErrors, readAccount } from "./AccountFields";
import { logIn, signUp } from "./password";
import styles from "./login.module.css";

type Mode = "login" | "signup";
const never = () => () => {};
const SOMETHING = { message: "Something went wrong. Try again.", retryable: true };

/** Log in and sign up on one page. What was typed stays when somebody switches between them. */
export function AccountForm({ ways }: { ways: SignInWays }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [mode, setMode] = useState<Mode>("login");
  const [errors, setErrors] = useState<AccountErrors>({});
  const [problem, setProblem] = useState<{ message: string; retryable: boolean } | null>(null);
  const [needsMail, setNeedsMail] = useState(false);
  const [sending, setSending] = useState(false);
  const [opening, startOpening] = useTransition();
  const busy = sending || opening;
  // Until the script is there, sending the form would bring the password to our own server.
  const isReady = useSyncExternalStore(never, () => true, () => false);
  /** Accepted by Supabase, while our own server did not answer. Trying again must not sign up twice. */
  const accepted = useRef<{ for: string; tokens: AccountRequest } | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const { email, password, errors: found } = readAccount(form.current!, mode === "signup");
    flushSync(() => {
      setErrors(found);
      setProblem(null);
      setNeedsMail(false);
    });
    if (Object.keys(found).length > 0) return form.current!.querySelector<HTMLElement>("[aria-invalid]")?.focus();
    setSending(true);
    try {
      const key = JSON.stringify([mode, email, password]);
      if (accepted.current?.for !== key) {
        const tokens = mode === "login" ? await logIn(ways, email, password) : await signUp(ways, email, password);
        if (!tokens) return setNeedsMail(true);
        accepted.current = { for: key, tokens };
      }
      const { next } = await signIn.enter(accepted.current!.tokens);
      // Nothing is removed here: what this device still has to send may be this person's. See rememberPerson.
      startOpening(() => router.replace(next));
    } catch (reason) {
      const isOver = reason instanceof ApiError && reason.code === "NOT_SIGNED_IN";
      if (isOver) accepted.current = null;
      setProblem(isOver ? SOMETHING : reason instanceof ApiError ? reason : SOMETHING);
    } finally {
      setSending(false);
    }
  };

  const isNew = mode === "signup";
  return (
    <form ref={form} className={styles.form} method="post" onSubmit={(event) => void submit(event)} noValidate>
      <ChipGroup<Mode>
        label="Do you have an account?" value={mode} options={[{ value: "login", label: "Yes, log in" }, { value: "signup", label: "No, sign up" }]}
        onChange={(next) => {
          if (busy) return;
          setMode(next);
          setErrors({});
          setProblem(null);
          setNeedsMail(false);
        }}
      />
      {problem && <InView on={problem}><ErrorNote error={problem} /></InView>}
      {needsMail && (
        <InView on={needsMail}>
          <Banner><p>Look in your mail for a link from us and open it. Then log in here. If no mail comes, you may have an account already.</p></Banner>
        </InView>
      )}
      <AccountFields isNew={isNew} errors={errors} />
      <Button type="submit" disabled={!isReady} busy={busy} busyText={isNew ? "Signing up…" : "Logging in…"}>{isNew ? "Sign up" : "Log in"}</Button>
      {isNew ? <p>Only for adults.</p> : (
        <details className={styles.more}>
          <summary>Forgot your password?</summary>
          <p>We cannot give you a new password yet. You can sign up with another email address, or continue as a guest.</p>
        </details>
      )}
    </form>
  );
}
