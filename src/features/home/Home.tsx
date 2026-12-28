"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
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
import { STILL_SAVING, STOPPED_TITLE, useIsStopping, useStopped } from "../stopped";
import { UNSAVED_INSIDE } from "../unsaved";
import { UnsavedNote } from "../UnsavedNote";
import { resumeUnsent } from "../unsent";
import { CallCoach } from "./CallCoach";
import styles from "./home.module.css";
import { NextWorkout } from "./NextWorkout";
import { PlanCard } from "./PlanCard";
import { StreakCard } from "./StreakCard";
import { useHome } from "./useHome";
import { dayOf, shortDay, splitWhen } from "./words";

const momentOf = ({ next, serverNow, timeZone }: HomeView): string => `${dayOf(serverNow, timeZone)} ${next?.id} ${next?.startAt}`;

export function Home({ owner }: { owner: string }) {
  const { home, problem, isRetrying, retry, refresh, accept, urgentCall, closeUrgent } = useHome();
  const [news, setNews] = useState({ text: "", about: "" });
  // A call that ended just before may still have its answers to save.
  useEffect(() => resumeUnsent(owner, accept), [owner, accept]);
  const stopped = useStopped(owner, home?.next?.id);
  const isRingStopped = useStopped(owner, home?.activeCall?.workout.id) !== "no";
  const isStopping = useIsStopping(owner);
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

  const saved = (next: HomeView, text: string) => {
    wasUsed.current = true;
    accept(next);
    setNews({ text, about: momentOf(next) });
  };
  // Words such as "tomorrow" are wrong on another day, and the note is old once the plan changes again.
  const isNewsFresh = news.about === momentOf(home);
  const coach = <CallCoach home={home} onChange={() => void refresh()} />;
  const isRinging = home.activeCall?.state === "ringing" && !isRingStopped;

  return (
    <main ref={main} tabIndex={-1} className={styles.home}>
      <div className={styles.top}>
        <p>Hi {home.displayName}</p>
        {home.demo && <p className={styles.demo}>Demo data</p>}
        <Link href="/app/settings" className={styles.settings}>Settings</Link>
      </div>

      <div role="alert" className={styles.alert}>
        {isRinging && (
          <p className={styles.ringing}>
            Coach is calling <Link href={`/app/live?call=${home.activeCall!.id}`}>Answer</Link>
          </p>
        )}
      </div>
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

      {home.missedCall && !home.activeCall && (
        <Banner>
          <p>The coach called you {home.missedCall}.</p>
        </Banner>
      )}

      {home.toConfirm && (home.toConfirm.hasSets || hasKeptSets(home.toConfirm.id)) && (
        <section className={styles.next}>
          <h2>Did you finish yesterday?</h2>
          <p>Your sets from yesterday are here. Check them and save your workout.</p>
          <Link href="/app/live?log=yesterday" className={styles.start}>Check yesterday’s sets</Link>
        </section>
      )}

      {stopped === "no" ? (
        <>
          {home.shortCall && <Today {...home.shortCall} />}
          {home.shortCall && coach}
          <NextWorkout home={home} onSaved={saved} onStale={() => void refresh()} />
          {!home.shortCall && coach}
        </>
      ) : (
        <section className={styles.next}>
          <h1 className={styles.nothing}>{STOPPED_TITLE}</h1>
          <p role="status">{stopped === "saving" && STILL_SAVING}</p>
        </section>
      )}
      <StreakCard home={home} canLog={stopped === "no"} />
      <PlanCard plan={home.plan} />
      <InstallNote canPutOff />

      <section className={styles.note}>
        <h2>Form note</h2>
        <p>{home.insight.text}</p>
      </section>

      {home.upcoming.length > 0 && (
        <section className={styles.later}>
          <h2>Coming up</h2>
          <ul>
            {home.upcoming.map((workout) => {
              const { day, clock, half } = splitWhen(workout.when);
              return (
                <li key={workout.id}>
                  <b>{day === "Today" || day === "Tomorrow" ? day : shortDay(workout.date)}</b>
                  <span className={styles.type}>{workout.name ?? workout.type}</span>
                  <span>
                    {clock} {half}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </main>
  );
}

/** The day that is done, with what its log holds. */
function Today({ name, logged }: NonNullable<HomeView["shortCall"]>) {
  return (
    <section className={styles.next}>
      <p className={styles.about}>Today</p>
      <h2>{name} is done.</h2>
      {logged.length === 0 ? <p>No sets saved yet. Tell the coach what you did.</p> : (
        <ul className={styles.moves}>
          {logged.map((move) => (
            <li key={move.name}>
              <span>{move.name}</span>
              <b>{move.amounts}</b>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Loading() {
  return (
    <>
      <p className={styles.unseen}>Loading your plan…</p>
      <Skeleton width="7rem" height="1.6rem" />
      <Skeleton height="27rem" />
      <Skeleton height="14rem" />
      <Skeleton height="8.5rem" />
    </>
  );
}
