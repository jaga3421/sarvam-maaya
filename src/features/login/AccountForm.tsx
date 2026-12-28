"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { flushSync } from "react-dom";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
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

interface Props {
  ways: SignInWays;
  /** On the home page, which has less room: a button to the demo, and help with the password only after trouble. */
  isShort?: boolean;
}

/** Log in and sign up on one page. What was typed stays when somebody switches between them. */
export function AccountForm({ ways, isShort = false }: Props) {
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
  const change = () => {
    if (busy) return;
    flushSync(() => {
      setMode(isNew ? "login" : "signup");
      setErrors({});
      setProblem(null);
      setNeedsMail(false);
    });
    const [email, password] = ["email", "password"].map((name) => form.current!.elements.namedItem(name) as HTMLInputElement);
    (email!.value ? password! : email!).focus();
  };

  return (
    <form ref={form} className={styles.form} method="post" aria-label={isNew ? "Sign up" : "Log in"} onSubmit={(event) => void submit(event)} noValidate>
      {isNew && <h2>Make your account</h2>}
      {problem && <InView on={problem}><ErrorNote error={problem} /></InView>}
      {needsMail && (
        <InView on={needsMail}>
          <Banner><p>Look in your mail for a link from us and open it. Then log in here. If no mail comes, you may have an account already.</p></Banner>
        </InView>
      )}
      <AccountFields isNew={isNew} errors={errors} />
      <Button type="submit" disabled={!isReady} busy={busy} busyText={isNew ? "Signing up…" : "Logging in…"}>{isNew ? "Sign up" : "Log in"}</Button>
      <div className={styles.ways}>
        <Button tone="plain" onClick={change}>{isNew ? "Log in instead" : "Sign up"}</Button>
        {isShort && <ButtonLink href="/login?demo" tone="plain" className={styles.demo}>Try the demo</ButtonLink>}
      </div>
      {isNew ? <p>Only for adults.</p> : (!isShort || problem) && (
        <details className={styles.more}>
          <summary>Forgot your password?</summary>
          <p>We cannot give you a new password yet. You can sign up with another email address, or try the demo.</p>
        </details>
      )}
    </form>
  );
}
