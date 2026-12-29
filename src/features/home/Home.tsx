"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import type { HomeView } from "@/contracts/calls";
import { hasKeptSets } from "../workout/storage";
import { PainAdvice } from "../pain/PainAdvice";
import { URGENT } from "../pain/seen";
import { ReportNote } from "../pain/ReportNote";
import { InstallNote } from "../push/InstallNote";
import { Notifications } from "../push/Notifications";
import { PhoneSteps } from "../push/PhoneSteps";
import { isReadyHere, onPermission, permission } from "../push/subscription";
import { STILL_SAVING, STOPPED_TITLE, useIsStopping, useStopped } from "../stopped";
import { readKey, Tour } from "../tour/Tour";
import { UNSAVED_INSIDE } from "../unsaved";
import { UnsavedNote } from "../UnsavedNote";
import { resumeUnsent } from "../unsent";
import styles from "./home.module.css";
import { CallsReady, hasPassed } from "./CallsReady";
import { PlanCard } from "./PlanCard";
import { StreakCard } from "./StreakCard";
import { TodayCard } from "./TodayCard";
import { useHome } from "./useHome";
import { dayOf } from "./words";

const momentOf = ({ next, serverNow, timeZone }: HomeView): string => `${dayOf(serverNow, timeZone)} ${next?.id} ${next?.startAt}`;

export function Home({ owner }: { owner: string }) {
  const { home, problem, isRetrying, retry, refresh, accept, urgentCall, closeUrgent } = useHome();
  const [news, setNews] = useState({ text: "", about: "" });
  // A call that ended just before may still have its answers to save.
  useEffect(() => resumeUnsent(owner, accept), [owner, accept]);
  const stopped = useStopped(owner, home?.next?.id);
  const isRingStopped = useStopped(owner, home?.activeCall?.workout.id) !== "no";
  const isStopping = useIsStopping(owner);
  // Read again whenever the phone changes its answer.
  useSyncExternalStore(onPermission, permission, () => null);
  const main = useRef<HTMLElement>(null);
  const wasUsed = useRef(false);
  // A tapped button can be gone with what it did. Then a keyboard goes on here, and not at the top of the browser.
  useEffect(() => {
    if (wasUsed.current && document.activeElement === document.body) main.current?.focus({ preventScroll: true });
    wasUsed.current = false;
  }, [home, problem]);
  const again = () => {
    wasUsed.current = true;
    retry();
  };

  // Somebody who has just chosen a demo person. Everybody else had the same steps at the end of the set-up.
  const [isReady, setReady] = useState(false);

  if (urgentCall) return <PainAdvice pain={URGENT} onClose={closeUrgent} onStop={null} />;
  if (!home) {
    return (
      <main ref={main} tabIndex={-1} className={styles.home} aria-busy={!problem}>
        {problem ? (
          <>
            <h1>We could not load your plan.</h1>
            {isStopping && <Banner><p>{STOPPED_TITLE} {STILL_SAVING}</p></Banner>}
            <ErrorNote error={problem} onRetry={again} />
          </>
        ) : (
          <Loading />
        )}
      </main>
    );
  }

  if (home.demo && !isReady && !home.activeCall && readKey() === "1" && !hasPassed(owner)) {
    return <CallsReady owner={owner} hasConsent={home.callsConsent} onDone={() => { setReady(true); void refresh(); }} />;
  }

  const saved = (next: HomeView, text: string) => {
    wasUsed.current = true;
    accept(next);
    setNews({ text, about: momentOf(next) });
  };
  // Words such as "tomorrow" are wrong on another day, and the note is old once the plan changes again.
  const isNewsFresh = news.about === momentOf(home);
  const isRinging = home.activeCall?.state === "ringing" && !isRingStopped;
  const onStale = () => {
    wasUsed.current = true;
    return refresh();
  };

  return (
    <main ref={main} tabIndex={-1} className={styles.home}>
      <div role="alert" className={styles.unseen}>{isRinging && "Maaya is calling."}</div>
      {/* Trying again does not help when somebody else is signed in. SignedIn.tsx says that. */}
      {problem && problem.code !== "OTHER_PERSON" && (
        <Banner tone="warn">
          <p>Could not refresh.</p>
          <Button tone="quiet" className={styles.retry} busy={isRetrying} busyText="Trying…" onClick={again}>
            Try again
          </Button>
        </Banner>
      )}
      <div role="status" className={styles.alert}>
        {isNewsFresh && (
          <Banner>
            <p>{news.text}</p>
          </Banner>
        )}
      </div>

      <ReportNote />
      <UnsavedNote text={UNSAVED_INSIDE} />

      {home.toConfirm && (home.toConfirm.hasSets || hasKeptSets(home.toConfirm.id)) && (
        <section className={styles.yesterday}>
          <h2>Did you finish yesterday?</h2>
          <p>Your sets from yesterday are here. Check them and save your workout.</p>
          <div className={styles.pair}>
            <Link href="/app/live?log=yesterday" className={styles.start}>Check yesterday’s sets</Link>
            <Link href="/app/talk?log=yesterday" className={styles.other}>Tell Maaya</Link>
          </div>
        </section>
      )}

      <div className={styles.cards}>
        {/* A ring for a workout that was stopped here is not shown. */}
        <TodayCard home={isRingStopped ? { ...home, activeCall: null } : home} stopped={isRinging ? "no" : stopped} onSaved={saved} onStale={onStale} />
        <div className={styles.side}>
          <StreakCard home={home} canLog={stopped === "no"} />
          <PlanCard plan={home.plan} howTo={home.howTo} />
        </div>
        <div className={styles.rest}>
          {home.callsConsent && stopped === "no" && (isReadyHere(home.pushReady) ? <PhoneSteps /> : <Notifications onReady={() => void refresh()} />)}
          <InstallNote canPutOff />
        </div>
      </div>
      {!home.activeCall && stopped === "no" && <Tour owner={owner} isDemo={home.demo} seen={home.tourSeen} />}
    </main>
  );
}

function Loading() {
  return (
    <>
      <p className={styles.unseen}>Loading your plan…</p>
      <div className={styles.cards}>
        <Skeleton height="17rem" />
        <div className={styles.side}>
          <Skeleton height="18rem" />
          <Skeleton height="16rem" />
        </div>
      </div>
    </>
  );
}
