"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/Button";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { ApiError } from "../api";
import { leave } from "../leave";
import { DeleteEverything } from "../settings/DeleteEverything";
import { HasAccount, useApi } from "../useApi";
import { checkStep, type Draft, emptyDraft, PLAN, type Problems } from "./draft";
import { PlanView } from "./PlanView";
import { STEP_VIEWS } from "./steps";
import { clearSaved, readSaved, type Saved, writeDone, writeSaved } from "./storage";
import styles from "./onboarding.module.css";

interface Props { userId: string; hasProfile: boolean }

const never = () => () => {};

/** Chrome still uses the old name of the Indian time zone. */
const here = (): string => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return !zone || zone === "Asia/Calcutta" ? "Asia/Kolkata" : zone;
};

/** The draft and the time zone are only known in the browser, so the server sends the frame alone. */
export function Onboarding(props: Props) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  return <main className={styles.setup}>{inBrowser ? <Start {...props} /> : <Waiting />}</main>;
}

const Waiting = () => (
  <div className={styles.waiting}>
    <Skeleton width="60%" height="2rem" />
    <Skeleton height="12rem" />
  </div>
);

/** The way back for someone who tapped the wrong card, or logged in to the wrong account. */
function OtherPerson({ onDelete }: { onDelete: () => void }) {
  const api = useApi();
  const hasAccount = useContext(HasAccount);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null);
  const goBack = async () => {
    setLeaving(true);
    setError(null);
    try {
      await leave(api);
      clearSaved();
    } catch (reason) {
      setError(reason instanceof ApiError ? reason : { message: "Something went wrong. Try again.", retryable: true });
      setLeaving(false);
    }
  };
  return (
    <div className={styles.other}>
      {error && <ErrorNote error={error} />}
      <Button tone="quiet" busy={leaving} busyText="Leaving…" onClick={goBack}>{hasAccount ? "Log out" : "Choose another person"}</Button>
      {hasAccount && <Button tone="quiet" disabled={leaving} onClick={onDelete}>Delete my account</Button>}
    </div>
  );
}

function Start({ userId, hasProfile }: Props) {
  const router = useRouter();
  const [saved] = useState(() => readSaved(userId));
  const isDone = saved === "done" || (saved === null && hasProfile);
  useEffect(() => {
    if (isDone) router.replace("/app/home");
  }, [isDone, router]);
  if (isDone) return <Waiting />;
  return <Flow userId={userId} initial={saved ?? { step: 1, draft: emptyDraft(here()) }} />;
}

function Flow({ userId, initial }: { userId: string; initial: Saved }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState(initial.draft);
  const [step, setStep] = useState<number>(() => window.history.state?.setup ?? initial.step);
  const [problems, setProblems] = useState<Problems>({});
  const [isDeleting, setDeleting] = useState(false);
  const api = useApi();

  useEffect(() => writeSaved(userId, { step, draft }), [userId, step, draft]);
  useEffect(() => {
    window.scrollTo(0, 0);   // no short form: newer browsers return a promise here, which React refuses
  }, [step]);

  // Each step is a history entry, so the browser's Back button goes one step back. An entry also names the step
  // before it. The rest of the state belongs to Next.js.
  useEffect(() => {
    if (window.history.state?.setup === undefined) window.history.replaceState({ ...window.history.state, setup: initial.step }, "");
    const onBack = (event: PopStateEvent) => {
      if (typeof event.state?.setup !== "number") return;
      setProblems({});
      setStep(event.state.setup);
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [initial.step]);

  const go = (next: number) => {
    window.history.pushState({ ...window.history.state, setup: next, before: step }, "");
    setProblems({});
    setStep(next);
  };
  const back = () => {
    if (window.history.state?.before === step - 1) return window.history.back();
    window.history.replaceState({ ...window.history.state, setup: step - 1, before: undefined }, "");
    setProblems({});
    setStep(step - 1);
  };
  /** Shows what is wrong and moves the focus to the first field that needs a change. */
  const showProblems = (found: Problems) => {
    flushSync(() => setProblems(found));
    form.current?.querySelector<HTMLElement>("[aria-invalid], [data-invalid] input")?.focus();
  };

  const change = (changes: Partial<Draft>) => {
    setDraft((old) => ({ ...old, ...changes }));
    setProblems((old) => Object.fromEntries(Object.entries(old).filter(([field]) => !(field in changes))));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = checkStep(step, draft, new Date().toISOString());
    if (Object.keys(found).length > 0) showProblems(found);
    else go(step + 1);
  };

  if (step >= PLAN) {
    return (
      <PlanView
        draft={draft}
        onSend={(sent) => change({ sent })}
        onChange={() => go(4)}
        onWrong={(wrongStep, found) => {
          flushSync(() => go(wrongStep));
          showProblems(found);
        }}
        onDone={() => {
          writeDone(userId);
          router.replace("/app/home");
        }}
      />
    );
  }

  const { title, View } = STEP_VIEWS[step - 1]!;
  return (
    <>
      <form ref={form} className={styles.step} method="post" onSubmit={submit} noValidate>
        <div className={styles.top}>
          <p>Step {step} of {STEP_VIEWS.length}</p>
          <div className={styles.track} aria-hidden="true">
            {STEP_VIEWS.map((view, index) => <span key={view.title} className={index < step ? styles.reached : undefined} />)}
          </div>
          <FocusHeading key={step}>{title}</FocusHeading>
        </div>
        <View draft={draft} problems={problems} change={change} />
        {step === 1 && <OtherPerson onDelete={() => setDeleting(true)} />}
        <div className={styles.actions}>
          {step > 1 && <Button tone="plain" onClick={back}>Back</Button>}
          <Button type="submit">{step === STEP_VIEWS.length ? "See my plan" : "Next"}</Button>
        </div>
      </form>
      <Sheet open={isDeleting} title="Delete everything?" onClose={() => setDeleting(false)}>
        {isDeleting && api.owner && <DeleteEverything owner={api.owner} onKeep={() => setDeleting(false)} />}
      </Sheet>
    </>
  );
}
