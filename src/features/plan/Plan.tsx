"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { Skeleton } from "@/components/ui/Skeleton";
import type { HomeView } from "@/contracts/calls";
import type { PlanDraft } from "@/contracts/documents";
import type { ProfileView } from "@/contracts/profile";
import { ApiError } from "../api";
import { HowTo, Moves } from "../home/HowTo";
import { type Problem, problemOf } from "../home/useHome";
import { aboutNothing } from "../home/words";
import { OwnPlan } from "../own-plan/OwnPlan";
import { PlanReview } from "../own-plan/PlanReview";
import { useApi } from "../useApi";
import { type Day, daysOf, hasWorkouts } from "./days";
import styles from "./plan.module.css";

interface Data { view: ProfileView; home: HomeView }

/** The next seven days, and the plan of the person's own. */
export function Plan() {
  const api = useApi();
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [page, setPage] = useState<PlanDraft | null>(null);
  /** Counts the changes of the plan. After each one the page begins at its heading again. */
  const [changes, setChanges] = useState(0);
  // Only the newest answer counts.
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const [view, home] = await Promise.all([api.getProfile(), api.getHome()]);
      if (mine !== turn.current) return;
      setData({ view, home });
      setProblem(null);
    } catch (error) {
      if (mine !== turn.current) return;
      if (error instanceof ApiError && error.code === "NOT_SIGNED_IN") return;   // the API client opens the sign-in page
      setProblem(problemOf(error));
    }
  }, [api]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const again = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void load();
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("online", again);
    return () => {
      clearTimeout(first);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("online", again);
    };
  }, [load]);

  const profile = data?.view.profile;
  const isOwn = !!data?.view.ownPlan;
  const accept = (home: HomeView) => {
    setData((now) => now && { ...now, home });
    setPage(null);
    setChanges((count) => count + 1);
    void load();
  };
  if (page && profile) {
    return (
      <main className={styles.page}>
        <PlanReview draft={page} profile={profile} isOwn={isOwn} onClose={() => setPage(null)} onSaved={accept} />
      </main>
    );
  }
  return (
    <main className={styles.page} aria-busy={!data && !problem}>
      <FocusHeading key={changes}>My workout plan</FocusHeading>
      <div role="status" className={styles.news}>{changes > 0 && <Banner><p>Your plan is updated.</p></Banner>}</div>
      {!data && (problem ? <ErrorNote error={problem} onRetry={() => { setProblem(null); void load(); }} />
        : <><Skeleton height="14rem" /><Skeleton height="4.5rem" /><Skeleton height="4.5rem" /></>)}
      {data && profile && (
        <>
          {!hasWorkouts(data.home) && <Banner><p>{aboutNothing(data.home)}</p></Banner>}
          <ol className={styles.days}>
            {daysOf({ profile, home: data.home }).map((day, ahead) => <li key={day.date}><DayPart day={day} isToday={ahead === 0} howTo={data.home.howTo} onShow={setShown} /></li>)}
          </ol>
          <HowTo name={shown} howTo={data.home.howTo} onClose={() => setShown(null)} />
          <Card className={styles.own}>
            <h2>Use my own plan</h2>
            <OwnPlan isOwn={isOwn} onDraft={setPage} onBack={accept} />
          </Card>
        </>
      )}
    </main>
  );
}

function DayPart({ day: { name, about, clock, note, moves, said }, isToday, howTo, onShow }: { day: Day; isToday: boolean; howTo: HomeView["howTo"]; onShow: (name: string) => void }) {
  const title = (
    <>
      <h2>{name}</h2>
      <p className={styles.about}><span>{about}</span>{clock && <> <span className={styles.clock}>{clock}</span></>}</p>
    </>
  );
  const list = <Moves moves={moves} howTo={howTo} onShow={onShow} />;
  if (isToday || moves.length === 0) {
    return <div className={isToday ? `${styles.day} ${styles.today}` : styles.day}>{title}{note && <p>{note}</p>}{moves.length > 0 && list}{said && <p><b>Your note:</b> {said}</p>}</div>;
  }
  return <details className={styles.day}><summary><div>{title}</div></summary>{note && <p className={styles.why}>{note}</p>}{list}</details>;
}
