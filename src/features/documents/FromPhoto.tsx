"use client";

import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useSettled } from "@/components/ui/useSettled";
import type { DocumentDraft, DocumentKind } from "@/contracts/documents";
import { draftNotes } from "@/domain/documents";
import { ApiError } from "../api";
import { problemOf } from "../home/useHome";
import styles from "./documents.module.css";
import { PhotoConsent } from "./PhotoConsent";
import { isPermitted, isTakenBack, onPermission, savePermission, STOPPED } from "./permission";
import { prepare } from "./prepare";
import { type Outcome, readPage } from "./read";
import { useApi } from "../useApi";

type Step = "ready" | "opening" | "preview" | "reading";

/** Settings has both. */
const NAME: Record<DocumentKind, string> = { measurements: "Upload a photo of my measurements", plan: "Read my plan from a photo", log: "Log it from a photo" };
const EMPTY: Record<DocumentKind, string> = {
  measurements: "We could not find any body measurements on this page.",
  plan: "We could not find any exercises on this page.",
  log: "We could not find any sets on this page.",
};
/** A plan cannot be typed, so there the sentence ends earlier. */
const say = (kind: DocumentKind, text: string): string => `${text}${kind === "plan" ? "" : ", or type it"}.`;
const UNOPENED = {
  unopened: "We cannot open this photo. Take a new one",
  tooBig: "This file is too big. Choose one of up to 4 MB",
};
const NOTHING: Record<Exclude<(Outcome & { state: "nothing" })["problem"], "empty">, string> = {
  unreadable: "We could not read this page. Take a clearer photo",
  too_long: "This file has more than 3 pages. Choose a shorter one",
  late: "This takes too long. Try again",
};

interface Props {
  kind: DocumentKind;
  /** What was read and checked. Nothing is saved: the form shows it, and the person decides. */
  onDraft: (draft: DocumentDraft) => void;
}

/**
 * Reads a form from one photo or PDF that the person chooses. Nothing leaves the phone before the consent is saved and
 * "Use this photo" is tapped. The page around it stays usable, and leaving it forgets everything.
 */
export function FromPhoto({ kind, onDraft }: Props) {
  const api = useApi();
  const [step, setStep] = useState<Step>("ready");
  const [isAllowed, setAllowed] = useState(false);
  const [isAsking, setAsking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** Without an address it is a PDF, which is not shown. */
  const [chosen, setChosen] = useState<{ page: Blob; address: string | null } | null>(null);
  const isSettled = useSettled(step);
  const part = useRef<HTMLElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** The consent on its way to the server. Sending a page waits for it. */
  const consent = useRef<Promise<unknown> | null>(null);
  const work = useRef<AbortController | null>(null);
  const shown = useRef<Step>("ready");
  /** The newest one, because somebody can type while the page is being read. */
  const give = useRef(onDraft);
  useEffect(() => {
    give.current = onDraft;
  });

  // Known before the first tap, because a browser opens the file chooser only straight after one. Until then we ask.
  useEffect(() => {
    let isShown = true;
    api.getProfile().then(({ consents }) => isShown && setAllowed(!isTakenBack(api) && (consents.documents?.granted ?? false)), () => {});
    return () => {
      isShown = false;
      work.current?.abort();
    };
  }, [api]);
  // The switch can be on the same page. A page on its way is stopped at once. One that only waits here stays, and asks first.
  useEffect(() => onPermission(api, (granted) => {
    setAllowed(granted);
    if (granted || (shown.current !== "opening" && shown.current !== "reading")) return false;
    work.current?.abort();
    consent.current = null;
    setChosen(null);
    setMessage(STOPPED);
    setStep("ready");
    return true;
  }), [api]);
  useEffect(() => () => {
    if (chosen?.address) URL.revokeObjectURL(chosen.address);
  }, [chosen]);
  // The button with the focus is gone. Someone who types in the form keeps theirs.
  useEffect(() => {
    if (shown.current !== step && document.activeElement === document.body) part.current?.focus({ preventScroll: true });
    shown.current = step;
  }, [step]);

  const pick = () => picker.current?.click();
  const start = () => {
    setMessage(null);
    if (isAllowed) pick();
    else setAsking(true);
  };
  const agree = () => {
    const saving = savePermission(api, true);
    saving.catch(() => {});   // told when the page is about to be sent
    consent.current = saving;
    setAllowed(true);
    if (chosen) void send();
    else pick();   // before anything is awaited
    setAsking(false);
  };
  const stop = () => {
    work.current?.abort();
    work.current = null;
    setChosen(null);
    setStep("ready");
    part.current?.focus();
  };

  const open = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";   // so that the same photo can be chosen again
    if (!file) return;
    work.current?.abort();
    const { signal } = (work.current = new AbortController());
    setMessage(null);
    setChosen(null);
    setStep("opening");
    const prepared = await prepare(file);
    if (signal.aborted) return;
    if ("problem" in prepared) {
      setMessage(say(kind, UNOPENED[prepared.problem]));
      return setStep("ready");
    }
    const { page } = prepared;
    setChosen({ page, address: page.type === "application/pdf" ? null : URL.createObjectURL(page) });
    setStep("preview");
  };

  const send = async () => {
    if (!chosen) return;
    const { signal } = (work.current = new AbortController());
    setMessage(null);
    setStep("reading");
    try {
      await consent.current;
      signal.throwIfAborted();
      consent.current = null;
      const isStillAllowed = await isPermitted(api);
      signal.throwIfAborted();
      if (!isStillAllowed) {
        // Taken back since. The photo stays here, and goes nowhere before the answer.
        setAllowed(false);
        setAsking(true);
        return setStep("preview");
      }
      const outcome = await readPage(api, kind, chosen.page, signal);
      if (signal.aborted) return;
      if (outcome.state === "done") {
        setMessage(["Done. Please check what we filled in.", ...draftNotes(outcome.draft)].join(" "));
        give.current(outcome.draft);
      } else setMessage(outcome.problem === "empty" ? EMPTY[kind] : say(kind, NOTHING[outcome.problem]));
    } catch (error) {
      if (signal.aborted) return;
      // Without a saved consent the next tap asks again.
      if (consent.current || (error instanceof ApiError && error.code === "CONSENT_NEEDED")) setAllowed(false);
      setMessage(problemOf(error).message);
      consent.current = null;
    }
    setChosen(null);
    setStep("ready");
  };

  return (
    <section ref={part} tabIndex={-1} className={styles.photo} aria-label={NAME[kind]}>
      <input ref={picker} type="file" hidden accept="image/*,application/pdf" aria-label="Photo or PDF" onChange={(event) => void open(event)} />
      {step === "preview" && chosen && (
        <>
          {/* oxlint-disable-next-line next/no-img-element -- it is only on this phone */}
          {chosen.address ? <img className={styles.preview} src={chosen.address} alt="The photo you chose" /> : <p>You chose a PDF.</p>}
          <div className={styles.answers}>
            <Button busy={!isSettled} onClick={() => (isTakenBack(api) ? setAsking(true) : void send())}>{chosen.address ? "Use this photo" : "Use this PDF"}</Button>
            <Button tone="plain" onClick={pick}>Choose another</Button>
          </div>
        </>
      )}
      <p role="status">{step === "reading" ? "Reading your page. This can take up to a minute." : step === "opening" ? "Opening your photo…" : message}</p>
      {step === "reading" && <Button tone="plain" busy={!isSettled} onClick={stop}>Stop</Button>}
      {(step === "ready" || step === "opening") && <Button tone="plain" busy={step === "opening"} onClick={start}>{NAME[kind]}</Button>}
      {step === "ready" && kind === "measurements" && <p className={styles.hint}>A page with your measurements, such as the sheet from your gym or a health report. Not a picture of you.</p>}
      {step === "ready" && kind === "log" && <p className={styles.hint}>A page with your sets, such as your workout notebook or the sheet from your gym.</p>}
      <PhotoConsent kind={kind} chosen={chosen && (chosen.address ? "photo" : "PDF")} open={isAsking} onClose={() => setAsking(false)} onAgree={agree} />
    </section>
  );
}
