"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { InView } from "@/components/ui/InView";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { showFirstWrong } from "@/components/ui/show-wrong";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { ApiError } from "../api";
import { leave } from "../leave";
import type { Profile } from "@/domain/types";
import { type Problem, problemOf } from "../home/useHome";
import { rememberPerson } from "../person";
import { draftOf, withAgain } from "../settings/edit";
import { DeleteEverything } from "../settings/DeleteEverything";
import { HasAccount, useApi } from "../useApi";
import { FormVoice } from "../voice/FormVoice";
import { PainAdvice } from "../pain/PainAdvice";
import { NUMBERS } from "./body";
import { Cards } from "./Cards";
import { applyFields, checkPage, type Draft, emptyDraft, firstWrong, needsOf, PAGE, pageOf, type Problems, problemsOf, seenFields, skipBody, toProfile, withSent } from "./draft";
import { glow } from "./glow";
import { LastStep } from "./LastStep";
import { AboutYou, Times, Training } from "./steps";
import { clearSaved, readSaved, type Saved, writeDone, writeSaved } from "./storage";
import { YourBody } from "./YourBody";
import type { FormPage } from "@/domain/form-fields";
import styles from "./onboarding.module.css";

interface Props {
  owner: string;
  hasProfile: boolean;
  /** Once more, from the menu, with what is saved filled in. */
  isAgain: boolean;
  /** The voice agent is set up. */
  canCallLive?: boolean;
}

const TITLES = ["About you", "Measurements", "What Maaya does", "About your training", "Set your times", "Last step"];
/** The pages with a form, and something that one can say there. */
const FORMS: Partial<Record<number, { View: typeof AboutYou; voice: FormPage; example: string }>> = {
  [PAGE.about]: { View: AboutYou, voice: "about", example: "My name is Asha, I was born on 5 May 1998." },
  [PAGE.body]: { View: YourBody, voice: "body", example: "I am 162 centimetres and 60 kilos." },
  [PAGE.training]: { View: Training, voice: "training", example: "I am new to this, I have a mat, and nothing hurts." },
  [PAGE.times]: { View: Times, voice: "times", example: "I train at 7 in the evening. Sunday is my rest day." },
};

/** Longer than the time between the two taps of a double tap. */
const SETTLE_MS = 500;

const never = () => () => {};

/** Chrome still uses the old name of the Indian time zone. */
const here = (): string => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return !zone || zone === "Asia/Calcutta" ? "Asia/Kolkata" : zone;
};

/** The draft and the time zone are only known in the browser, so the server sends the frame alone. */
export function Onboarding(props: Props) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  // Before the draft is read or written: an old one, or one of somebody else, goes.
  useLayoutEffect(() => rememberPerson(props.owner), [props.owner]);
  if (!inBrowser) return <Waiting />;
  return props.isAgain ? <Again owner={props.owner} canCallLive={props.canCallLive} /> : <Start {...props} />;
}

const Waiting = () => (
  <main className={styles.setup}>
    <div className={styles.waiting}>
      <Skeleton width="60%" height="2rem" />
      <Skeleton height="12rem" />
    </div>
  </main>
);

/** The way back for someone who tapped the wrong card, or logged in to the wrong account. */
function useLeaving() {
  const api = useApi();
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
  return { leaving, error, goBack };
}

/** For a guest. */
function OtherPerson() {
  const { leaving, error, goBack } = useLeaving();
  return (
    <>
      {error && <ErrorNote error={error} />}
      <Button tone="quiet" busy={leaving} busyText="Leaving…" onClick={goBack}>Choose another person</Button>
    </>
  );
}

/** For somebody with an account. It must not stand inside the form of the setup, because it has a form of its own. */
function LeaveSetup({ open, onClose }: { open: boolean; onClose: () => void }) {
  const api = useApi();
  const { leaving, error, goBack } = useLeaving();
  const [isDeleting, setDeleting] = useState(false);
  const close = () => {
    setDeleting(false);
    onClose();
  };
  return (
    <Sheet open={open} title={isDeleting ? "Delete everything?" : "Leave the setup?"} onClose={close}>
      {open && (isDeleting ? api.owner && <DeleteEverything owner={api.owner} onKeep={close} /> : (
        <>
          {error && <ErrorNote error={error} />}
          <Button busy={leaving} busyText="Leaving…" onClick={goBack}>Log out</Button>
          <Button tone="quiet" disabled={leaving} onClick={() => setDeleting(true)}>Delete my account</Button>
        </>
      ))}
    </Sheet>
  );
}

function Start({ owner, hasProfile, canCallLive }: Omit<Props, "isAgain">) {
  const router = useRouter();
  const [saved] = useState(() => readSaved(owner));
  // The history can still hold the page of the person before, on the same device.
  const [initial] = useState(() => (saved === null || saved === "done"
    ? { page: 1, draft: emptyDraft(here()) } : { ...saved, page: (hasProfile ? null : pageIn(window.history.state)) ?? saved.page }));
  // With a profile, another draft is older than what is saved, and would write over it. Only "Last step" can still be open.
  // As it was at the start, because the profile is saved on the way.
  const [isDone] = useState(() => saved === "done" || (hasProfile && saved?.page !== PAGE.last));
  useEffect(() => {
    if (!isDone) return;
    if (saved !== null) writeDone(owner);
    router.replace("/app/home");
  }, [isDone, saved, owner, router]);
  if (isDone) return <Waiting />;
  return <Flow owner={owner} initial={initial} canCallLive={canCallLive} />;
}

/** The same pages, filled from the saved profile. Until page 5 is saved, nothing changes. */
function Again({ owner, canCallLive }: Pick<Props, "owner" | "canCallLive">) {
  const api = useApi();
  const [initial, setInitial] = useState<Saved | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let isShown = true;
    api.getProfile().then(({ profile, ownPlan }) => {
      if (!isShown) return;
      // An old profile has no date of birth. Now it is asked for.
      setInitial({ page: 1, draft: profile ? { ...draftOf(profile), adult: false, hasPlan: ownPlan ? true : null } : emptyDraft(here()) });
    }, (error: unknown) => isShown && setProblem(problemOf(error)));
    return () => {
      isShown = false;
    };
  }, [api, tries]);
  if (initial) return <Flow owner={owner} initial={initial} isAgain canCallLive={canCallLive} />;
  if (!problem) return <Waiting />;
  return (
    <main className={styles.setup}>
      <div className={styles.step}>
        <div className={styles.top}><FocusHeading>About you</FocusHeading></div>
        <ErrorNote error={problem} onRetry={() => { setProblem(null); setTries(tries + 1); }} />
        <ButtonLink href="/app/home" tone="plain">Close</ButtonLink>
      </div>
    </main>
  );
}

/** A page of the history of the browser. Another version of this page can have written it. */
const pageIn = (state: { setup?: unknown } | null): number | null =>
  (typeof state?.setup === "number" && state.setup >= 1 && state.setup <= PAGE.last ? state.setup : null);

function Flow({ owner, initial, isAgain = false, canCallLive = false }: { owner: string; initial: Saved; isAgain?: boolean; canCallLive?: boolean }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState(initial.draft);
  const [page, setPage] = useState(initial.page);
  /** Only for the hints of the voice panel. Going on checks again with the time of then. */
  const [openedAt] = useState(() => new Date().toISOString());
  const [settledPage, setSettledPage] = useState(initial.page);
  const [problems, setProblems] = useState<Problems>({});
  const [isLeavingOpen, setLeavingOpen] = useState(false);
  const hasAccount = useContext(HasAccount);
  const [isUrgent, setUrgent] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const api = useApi();

  useEffect(() => {
    if (!isAgain) writeSaved(owner, { page, draft });
  }, [owner, page, draft, isAgain]);
  useEffect(() => {
    window.scrollTo(0, 0);   // no short form: newer browsers return a promise here, which React refuses
  }, [page]);

  // The second tap of a double tap was meant for the page before.
  useEffect(() => {
    const timer = setTimeout(() => setSettledPage(page), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [page]);
  const saved = isAgain ? initial.draft : undefined;
  /** What the pages showed first, and each try to save, because also one without an answer can have been saved. */
  const known = useRef([initial.draft]);
  const frame = settledPage === page ? styles.setup : `${styles.setup} ${styles.fresh}`;

  // Each page is a history entry, so the browser's Back button goes one page back. An entry also names the page
  // before it, and how many entries of the setup are behind it. The rest of the state belongs to Next.js.
  const isRewound = useRef(false);
  /** Whether the save that is under way may still lead to the last page. Not once somebody has gone back meanwhile. */
  const leadsOn = useRef(false);
  useEffect(() => {
    const { depth } = (window.history.state ?? {}) as { depth?: unknown };
    // Begun again after a reload, as "once more" is: then the entries of the pages before are ahead, not behind.
    if (initial.page === 1 && typeof depth === "number" && depth > 0) {
      if (!isRewound.current) window.history.go(-depth);
      isRewound.current = true;
    } else if (pageIn(window.history.state) !== initial.page) window.history.replaceState({ ...window.history.state, setup: initial.page, before: undefined }, "");
    const onBack = (event: PopStateEvent) => {
      const to = pageIn(event.state);
      if (to === null) return;
      leadsOn.current = false;
      setProblems({});
      setPage(to);
    };
    window.addEventListener("popstate", onBack);
    return () => {
      leadsOn.current = false;
      window.removeEventListener("popstate", onBack);
    };
  }, [initial.page]);

  const go = (next: number) => {
    window.history.pushState({ ...window.history.state, setup: next, before: page, depth: (window.history.state?.depth ?? 0) + 1 }, "");
    setProblems({});
    setPage(next);
  };
  const back = () => {
    if (window.history.state?.before === page - 1) return window.history.back();
    window.history.replaceState({ ...window.history.state, setup: page - 1, before: undefined }, "");
    leadsOn.current = false;
    setProblems({});
    setPage(page - 1);
  };
  /** Shows what is wrong and moves the focus to the first field that needs a change. */
  const showProblems = (found: Problems) => {
    flushSync(() => setProblems(found));
    showFirstWrong(form.current);
  };

  const change = (changes: Partial<Draft>) => {
    // New numbers count, also after "Skip to next".
    const isMeasuring = !("skipsBody" in changes) && [...NUMBERS, "measuredOn" as const].some((field) => field in changes);
    setDraft((old) => ({ ...old, ...changes, ...(isMeasuring && { skipsBody: false }) }));
    setProblems((old) => Object.fromEntries(Object.entries(old).filter(([field]) => !(field in changes))));
  };
  /** Leads to a page with something wrong, and to the field. */
  const showWrong = (wrongPage: number, found: Problems) => {
    if (wrongPage !== page) flushSync(() => go(wrongPage));
    showProblems(found);
  };
  /** Saving the same answers again changes nothing, so a lost answer can be asked for again. */
  const save = async (complete: Draft) => {
    const now = new Date().toISOString();
    const wrong = firstWrong(complete, now, saved);
    if (wrong) return showWrong(wrong.page, wrong.problems);
    setSaving(true);
    leadsOn.current = true;
    setProblem(null);
    const starts = known.current;
    // Before the request, because its answer can get lost.
    known.current = [...starts, complete];
    change({ sent: withSent(complete, now) });
    try {
      const newest: Profile | null = isAgain ? (await api.getProfile()).profile : null;
      await api.saveProfile(newest ? withAgain(newest, starts, complete, now) : toProfile(complete, now));
      if (leadsOn.current) go(PAGE.last);
    } catch (error) {
      // They are on another page by now, and will save again from the last one.
      if (!leadsOn.current) return;
      const fields = error instanceof ApiError && error.code === "INVALID_INPUT" ? error.details?.fields : null;
      const found = Array.isArray(fields) ? problemsOf(fields.map(String), complete) : {};
      const wrongPage = pageOf(found);
      if (wrongPage) showWrong(wrongPage, found);
      else setProblem(problemOf(error));
    } finally {
      setSaving(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isSaving && page === PAGE.times) return;
    const complete = page === PAGE.body ? { ...draft, skipsBody: false } : draft;
    const found = checkPage(page, complete, new Date().toISOString(), saved);
    if (Object.keys(found).length > 0) return showProblems(found);
    if (page === PAGE.times) return void save(complete);
    setDraft(complete);
    go(page + 1);
  };

  // The advice has the whole screen. "Close" leads back to the form.
  if (isUrgent) return <PainAdvice pain={{ area: "other", urgent: true }} onClose={() => setUrgent(false)} onStop={null} />;
  const shown = FORMS[page];
  const top = (
    <div className={styles.top}>
      <div className={styles.bar}>
        {page > 1 && (
          <button type="button" className={styles.back} onClick={back} aria-label="Back">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
          </button>
        )}
        <p>Step {page} of {TITLES.length}</p>
        <div className={styles.dots} aria-hidden="true">
          {TITLES.map((title, index) => <span key={title} className={index + 1 === page ? styles.here : index + 1 < page ? styles.reached : undefined} />)}
        </div>
        {isAgain && <Link href="/app/home" replace className={styles.close}>Close</Link>}
      </div>
      <FocusHeading key={page}>{TITLES[page - 1]}</FocusHeading>
    </div>
  );
  if (page === PAGE.last) {
    return (
        <LastStep top={top} frame={frame} canCallLive={canCallLive} hasPlan={draft.hasPlan === true} onUnsaved={() => go(PAGE.times)} onDone={() => {
          writeDone(owner);
          router.replace("/app/home");
        }} />
    );
  }
  if (!shown) return <main className={frame}><div className={styles.step}>{top}<Cards onDone={() => go(page + 1)} /></div></main>;
  const { View, voice, example } = shown;
  return (
    <main className={frame}>
      <form ref={form} className={styles.step} method="post" onSubmit={submit} noValidate>
        {top}
        <FormVoice page={voice} language={draft.code} timeZone={draft.timeZone} example={example} onUrgent={() => setUrgent(true)}
          {...needsOf(page, draft, openedAt, saved)} onNext={() => form.current?.requestSubmit()}
          onFields={(fields) => {
            const seen = seenFields(draft, fields);
            flushSync(() => change(applyFields(draft, fields)));   // so that a field that opens can glow too
            glow(form.current, Object.keys(seen));
            return seen;
          }} />
        <View draft={draft} problems={problems} change={change} />
        {page === PAGE.about && !isAgain && (
          <div className={styles.other}>{hasAccount ? <Button tone="quiet" onClick={() => setLeavingOpen(true)}>Leave the setup</Button> : <OtherPerson />}</div>
        )}
        {problem && page === PAGE.times && <InView on={problem}><ErrorNote error={problem} onRetry={() => void save(draft)} /></InView>}
        <div className={`${styles.actions} ${styles.choices}`}>
          {page === PAGE.body && (
            <Button tone="quiet" onClick={() => {
              change(skipBody(draft, new Date().toISOString()));
              go(page + 1);
            }}>Skip to next</Button>
          )}
          <Button type="submit" busy={isSaving && page === PAGE.times} busyText="Making your plan…">All good, next</Button>
        </div>
      </form>
      <LeaveSetup open={isLeavingOpen} onClose={() => setLeavingOpen(false)} />
    </main>
  );
}
