import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import type { PlanDraft } from "@/contracts/documents";
import type { ProfileView } from "@/contracts/profile";
import { CallsConsent } from "../consent/CallsConsent";
import { type Problem, problemOf } from "../home/useHome";
import { OwnPlan } from "../own-plan/OwnPlan";
import { PlanReview } from "../own-plan/PlanReview";
import { Notifications } from "../push/Notifications";
import { useApi } from "../useApi";
import styles from "./onboarding.module.css";

interface Props {
  /** The heading of the page. The review of a plan has its own. */
  top: ReactNode;
  hasPlan: boolean;
  /** The answers were never saved. */
  onUnsaved: () => void;
  onDone: () => void;
}

/** After the answers are saved: a plan from paper, and the calls. Everything here can wait, so "Begin" always works. */
export function LastStep({ top, hasPlan, onUnsaved, onDone }: Props) {
  const api = useApi();
  const [view, setView] = useState<ProfileView | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [tries, setTries] = useState(0);
  const [review, setReview] = useState<PlanDraft | null>(null);
  /** The review was here a moment ago, so the focus has to come back. */
  const [wasReviewed, setWasReviewed] = useState(false);
  /** What was changed here. Null while it is as it was loaded. */
  const [isOwn, setOwn] = useState<boolean | null>(null);
  const [isLater, setLater] = useState(false);
  const [isAsking, setAsking] = useState(false);
  const [saidNo, setSaidNo] = useState(false);
  const [canRing, setCanRing] = useState(false);

  const goBack = useEffectEvent(onUnsaved);
  useEffect(() => {
    let isShown = true;
    api.getProfile().then((loaded) => {
      if (!isShown) return;
      if (loaded.profile) setView(loaded);
      else goBack();
    }, (error: unknown) => isShown && setProblem(problemOf(error)));
    return () => {
      isShown = false;
    };
  }, [api, tries]);

  const usesOwn = isOwn ?? view?.ownPlan !== undefined;
  const close = () => {
    setReview(null);
    setWasReviewed(true);
  };
  if (review && view?.profile) {
    return <PlanReview draft={review} profile={view.profile} isOwn={usesOwn} onClose={close} onSaved={() => { setOwn(true); close(); }} />;
  }
  const allowsCalls = view?.consents.calls?.granted ?? false;
  return (
    <div className={styles.step}>
      {top}
      <p>Your answers are saved, and your plan is ready.</p>
      {view?.profile?.measurements.length === 0 && <p>You can add your measurements in Settings.</p>}
      {problem && <ErrorNote error={problem} onRetry={() => { setProblem(null); setTries(tries + 1); }} />}
      {!view && !problem && <Skeleton height="12rem" />}
      {view && hasPlan && !isLater && (
        <Card aria-labelledby="own-plan" className={styles.last}>
          <h2 id="own-plan">Your own plan</h2>
          <OwnPlan isOwn={usesOwn} takesFocus={wasReviewed} onDraft={setReview} onBack={() => setOwn(false)} />
          {!usesOwn && <Button tone="quiet" onClick={() => setLater(true)}>I will do this later</Button>}
        </Card>
      )}
      {isLater && <p role="status">You can add your plan later in Settings.</p>}
      {view && (
        <Card aria-labelledby="calls" className={styles.last}>
          <h2 id="calls">May Maaya call you?</h2>
          {allowsCalls ? <p>Yes, she may call you. You can change this in Settings.</p> : (
            <>
              <p>Maaya is an AI coach, not a person. She calls you before and after a workout.</p>
              <div role="status">{saidNo && <p>No calls. You can change this in Settings.</p>}</div>
              <Button tone="plain" onClick={() => setAsking(true)}>Allow calls</Button>
            </>
          )}
          {allowsCalls && !canRing && <Notifications onReady={() => setCanRing(true)} />}
        </Card>
      )}
      <div className={styles.actions}><Button onClick={onDone}>Begin</Button></div>
      <CallsConsent open={isAsking} onClose={() => setAsking(false)} onSaved={(consents) => view && setView({ ...view, consents })}
        onAnswer={(granted) => { setSaidNo(!granted); setAsking(false); }} />
    </div>
  );
}
