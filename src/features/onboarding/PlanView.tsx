"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { Skeleton } from "@/components/ui/Skeleton";
import type { PlanDraft } from "@/contracts/documents";
import type { ProfileSaved } from "@/contracts/profile";
import { capitalise } from "@/domain/text";
import { ApiError } from "../api";
import { CallsConsent } from "../consent/CallsConsent";
import { OwnPlan } from "../own-plan/OwnPlan";
import { PlanReview } from "../own-plan/PlanReview";
import { type Draft, firstWrong, pageOf, type Problems, problemsOf, toProfile, withSent } from "./draft";
import { planDays, reasons } from "./week";
import styles from "./onboarding.module.css";
import { useApi } from "../useApi";

interface Props {
  draft: Draft;
  /** Before each request, because its answer can get lost. */
  onSend: (sent: Draft["sent"]) => void;
  onChange: () => void;
  /** An answer cannot be saved as it is. */
  onWrong: (page: number, problems: Problems) => void;
  onDone: () => void;
}

/** Saves the answers and shows the plan made from them. Saving the same answers again changes nothing. */
export function PlanView({ draft, onSend, onChange, onWrong, onDone }: Props) {
  const api = useApi();
  const [saved, setSaved] = useState<ProfileSaved | null>(null);
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null);
  const [asking, setAsking] = useState(false);
  const [page, setPage] = useState<PlanDraft | null>(null);

  const save = async (isWanted: () => boolean) => {
    const now = new Date().toISOString();
    const wrong = firstWrong(draft, now);
    if (wrong) return onWrong(wrong.page, wrong.problems);
    onSend(withSent(draft, now));
    try {
      const reply = await api.saveProfile(toProfile(draft, now));
      if (isWanted()) setSaved(reply);
    } catch (reason) {
      if (!isWanted()) return;
      const fields = reason instanceof ApiError && reason.code === "INVALID_INPUT" ? reason.details?.fields : null;
      const problems = Array.isArray(fields) ? problemsOf(fields.map(String), draft) : {};
      const wrongPage = pageOf(problems);
      if (wrongPage) return onWrong(wrongPage, problems);
      setError(reason instanceof ApiError ? reason : { message: "Something went wrong. Try again.", retryable: true });
    }
  };
  const start = useEffectEvent(save);
  useEffect(() => {
    let isShown = true;
    // After this effect, because a wrong answer changes the step at once.
    queueMicrotask(() => isShown && start(() => isShown));
    return () => {
      isShown = false;
    };
  }, []);

  const isOwn = saved !== null && [saved.home.next, ...saved.home.upcoming].some((card) => card?.isOwn);
  if (page && saved) {
    return (
      <PlanReview draft={page} profile={saved.profile} isOwn={isOwn} onClose={() => setPage(null)}
        onSaved={(home) => { setSaved({ ...saved, home }); setPage(null); }} />
    );
  }
  return (
    <div className={styles.step}>
      <div className={styles.top}>
        <FocusHeading>Your plan</FocusHeading>
        {saved && <p>{isOwn ? "The next 7 days, from your own plan." : "The next 7 days."}</p>}
      </div>
      {error && <ErrorNote error={error} onRetry={() => { setError(null); void save(() => true); }} />}
      {!saved && !error && (
        <div className={styles.waiting} role="status">
          <p>Making your plan…</p>
          <Skeleton height="6rem" />
          <Skeleton height="6rem" />
          <Skeleton height="6rem" />
        </div>
      )}
      {saved && <Plan saved={saved} />}
      {saved && draft.skipsBody && <p>You can add your measurements in Settings.</p>}
      {saved && <Card><OwnPlan isOwn={isOwn} onDraft={setPage} onBack={(home) => setSaved({ ...saved, home })} /></Card>}
      <div className={`${styles.actions} ${styles.choices}`}>
        {saved && <Button onClick={() => setAsking(true)}>Looks good</Button>}
        <Button tone="plain" onClick={onChange}>Change something</Button>
      </div>
      <CallsConsent open={asking} onClose={() => setAsking(false)} onAnswer={onDone} />
    </div>
  );
}

function Plan({ saved }: { saved: ProfileSaved }) {
  const groups = reasons(saved.profile);
  return (
    <>
      <ol className={styles.days}>
        {planDays(saved).map(({ date, name, workout, note }) => (
          <li key={date} className={workout ? styles.day : styles.rest}>
            <h2>{name}</h2>
            {workout ? (
              <>
                <p className={styles.kind}>{capitalise(workout.type)}<span>{workout.when.split(" at ").at(-1)}</span></p>
                <ul>
                  {workout.moves.map((move) => <li key={move.name}><span>{move.name}</span> <span>{move.target}</span></li>)}
                </ul>
              </>
            ) : <p>{note}</p>}
          </li>
        ))}
      </ol>
      {groups.length > 0 && (
        <Card aria-labelledby="left-out" className={styles.leftOut}>
          <h2 id="left-out">Left out for you</h2>
          <dl>
            {groups.map(({ why, names }) => (
              <div key={why}>
                <dt>{why}</dt>
                <dd>{names.join(", ")}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}
    </>
  );
}
