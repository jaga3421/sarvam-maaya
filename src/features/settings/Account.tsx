"use client";

import { type FormEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { CheckField } from "@/components/ui/CheckField";
import { showFirstWrong } from "@/components/ui/show-wrong";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Field } from "@/components/ui/Field";
import { InView } from "@/components/ui/InView";
import { useKeepSheetOpen } from "@/components/ui/Sheet";
import type { AccountRequest, AccountView } from "@/contracts/session";
import { ApiError } from "../api";
import { type Problem, problemOf } from "../home/useHome";
import { AccountFields, type AccountErrors, readAccount } from "../login/AccountFields";
import { changePassword, checkNew, keepGuest } from "../login/password";
import { repair } from "../push/subscription";
import { useApi } from "../useApi";
import styles from "./settings.module.css";

/** What both forms do with a tap: show what is wrong, or work and keep the sheet open meanwhile. */
function useForm<Errors extends object>(none: Errors) {
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState(none);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isBusy, setBusy] = useState(false);
  useKeepSheetOpen(isBusy);
  const send = async (found: Errors, work: () => Promise<void>) => {
    flushSync(() => {
      setErrors(found);
      setProblem(null);
    });
    if (Object.values(found).some(Boolean)) return showFirstWrong(form.current);
    setBusy(true);
    try {
      await work();
    } catch (error) {
      setProblem(problemOf(error));
    }
    setBusy(false);
  };
  return { form, errors, problem, isBusy, send };
}

/** A guest who started fresh becomes an account, and stays the same person with the same plan. */
export function KeepGuest({ account, name }: { account: AccountView; name: string }) {
  const api = useApi();
  const { form, errors, problem, isBusy, send } = useForm<AccountErrors>({});
  const [needsMail, setNeedsMail] = useState(false);
  const tries = useRef(new Set<string>());
  /** The address of an account that a try without an answer has made. */
  const [earlier, setEarlier] = useState<string | null>(null);

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    const { email, password, errors: found } = readAccount(form.current!, true);
    void send(found, async () => {
      setNeedsMail(false);
      const token = await api.getGuestToken().catch((error: unknown) => {
        // No guest any more: the account is there, and only this page has not heard of it.
        if (error instanceof ApiError && error.code === "FORBIDDEN") return null;
        throw error;
      });
      if (!token) return window.location.reload();
      const key = JSON.stringify([email, password]);
      const isRepeat = tries.current.size === 1 && tries.current.has(key);
      tries.current.add(key);
      const kept = await keepGuest(account.ways, token.accessToken, email, password);
      if (kept.state === "mail") return setNeedsMail(true);
      await api.keepGuest();
      if (kept.state === "earlier" && !isRepeat) return setEarlier(kept.email);
      window.location.reload();   // the page then knows the account
    });
  };
  if (earlier !== null) {
    return (
      <div className={styles.form}>
        <InView on={earlier}><Banner><p>An earlier try had already made your account. Log in with <strong>{earlier}</strong> and the password you typed first. We cannot change the address yet.</p></Banner></InView>
        <Button onClick={() => window.location.reload()}>OK</Button>
      </div>
    );
  }
  return (
    <form ref={form} className={styles.form} method="post" onSubmit={save} noValidate>
      <p>Everything here goes into the new account: the plan, workouts and calls of <strong>{name}</strong>. If that is not you, switch the person first.</p>
      {problem && <InView on={problem}><ErrorNote error={problem} /></InView>}
      {needsMail && <InView on={needsMail}><Banner><p>Look in your mail for a link from us and open it. Then you can log in with this address.</p></Banner></InView>}
      <AccountFields isNew errors={errors} />
      <Button type="submit" busy={isBusy} busyText="Saving…">Make an account</Button>
    </form>
  );
}

type PasswordErrors = { now?: string | null; next?: string | null };

export function ChangePassword({ account, onDone }: { account: AccountView; onDone: () => void }) {
  const api = useApi();
  const { form, errors, problem, isBusy, send } = useForm<PasswordErrors>({});
  const [isShown, setShown] = useState(false);
  /** The new password counts, but our server did not say that the other devices are out. */
  const [loose, setLoose] = useState<AccountRequest | null>(null);
  const type = isShown ? "text" : "password";

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    const field = (name: string) => (form.current!.elements.namedItem(name) as HTMLInputElement).value;
    const [now, next] = [field("now"), field("next")];
    void send({ now: now ? null : "Enter your password.", next: checkNew(next) }, async () => {
      const tokens = await changePassword(account.ways, account.email!, now, next);
      setLoose(tokens);
      await endOthers(tokens);
    });
  };
  const endOthers = async (tokens: AccountRequest) => {
    await api.replaceSession(tokens);
    // The server has forgotten all devices, this one too. If this fails, the next page does it.
    void repair(api.owner).catch(() => {});
    onDone();
  };
  if (loose && !isBusy) {
    return (
      <form ref={form} className={styles.form} method="post" onSubmit={(event) => {
        event.preventDefault();
        void send({}, () => endOthers(loose));
      }}>
        <Banner tone="warn"><p>Your password is changed, but your other devices may still be logged in for up to an hour, and may ring. Use the new password if this device asks you to log in again.</p></Banner>
        {problem && <InView on={problem}><ErrorNote error={problem} /></InView>}
        <Button type="submit">Log out the other devices</Button>
      </form>
    );
  }
  return (
    <form ref={form} className={styles.form} method="post" onSubmit={save} noValidate>
      <p>Your other devices are logged out when you do this.</p>
      {problem && <InView on={problem}><ErrorNote error={problem} /></InView>}
      {/* Tells a password manager whose password this is. */}
      <input hidden readOnly type="email" name="email" autoComplete="username" value={account.email ?? ""} />
      <Field label="Password now" name="now" type={type} autoComplete="current-password" maxLength={200} enterKeyHint="next" error={errors.now} />
      <Field label="New password" name="next" type={type} autoComplete="new-password" maxLength={200} enterKeyHint="go" hint="At least 8 characters." error={errors.next} />
      <CheckField label="Show passwords" checked={isShown} onChange={setShown} />
      <Button type="submit" busy={isBusy} busyText="Saving…">Change password</Button>
    </form>
  );
}
