import { type ReactNode, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import type { PlanDraft } from "@/contracts/documents";
import type { HomeView } from "@/contracts/calls";
import type { ProfileView } from "@/contracts/profile";
import { sayMaayaSpeaks } from "@/domain/library/names";
import { CallsConsent } from "../consent/CallsConsent";
import { type Problem, problemOf } from "../home/useHome";
import { OwnPlan } from "../own-plan/OwnPlan";
import { PlanReview } from "../own-plan/PlanReview";
import { DeviceSteps } from "../push/DeviceSteps";
import { useLiveTalk } from "../talk/useLiveTalk";
import { useApi } from "../useApi";
import { PlanCall, PlanTalk, useWishes } from "./PlanTalk";
import styles from "./onboarding.module.css";

interface Props {
  /** The heading of the page. The review of a plan has its own. */
  top: ReactNode;
  /** The class of the page. */
  frame: string | undefined;
  /** The voice agent is set up. */
  canCallLive: boolean;
  hasPlan: boolean;
  /** The answers were never saved. */
  onUnsaved: () => void;
  onDone: () => void;
}

/** After the answers are saved: a plan from paper, and the calls. Everything here can wait, so "Begin" always works. */
export function LastStep({ top, frame, canCallLive, hasPlan, onUnsaved, onDone }: Props) {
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
  const [home, setHome] = useState<HomeView | null>(null);
  /** The consent was asked for by "Talk to Maaya", so a yes calls her. */
  const [wantsTalk, setWantsTalk] = useState(false);
  const meter = useRef<HTMLDivElement>(null);
  const data = view?.profile && home ? { profile: view.profile, home } : null;
  const wishes = useWishes(data, (saved) => {
    setHome(saved.home);
    setView((now) => now && { ...now, profile: saved.profile });
  });
  // The coach can have moved a workout. Without an answer the old plan stays, and the next look brings the new one.
  const refresh = useCallback(async () => {
    await Promise.all([api.getHome().then(setHome), api.getProfile().then(setView)]).catch(() => {});
  }, [api]);
  const live = useLiveTalk({ refresh, onLevel: (level) => meter.current?.style.setProperty("--level", level.toFixed(2)), onSaid: wishes.hear });
  const hasEnded = live.call === null || live.call.phase === "over";
  const readWishes = useEffectEvent(() => void wishes.read());
  useEffect(() => {
    if (hasEnded) readWishes();
  }, [hasEnded]);

  const goBack = useEffectEvent(onUnsaved);
  useEffect(() => {
    let isShown = true;
    void api.getHome().then((loaded) => isShown && setHome(loaded), () => {});   // without it, only the plan is not shown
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
    return <main className={frame}><PlanReview draft={review} profile={view.profile} isOwn={usesOwn} onClose={close} onSaved={() => { setOwn(true); close(); }} /></main>;
  }
  if (live.call) return <PlanCall live={live} when={home?.next?.when ?? null} meter={meter} onAgain={live.start} onClose={live.close} />;
  if (wishes.advice) return wishes.advice;
  const allowsCalls = view?.consents.calls?.granted ?? false;
  return (
    <main className={frame}><div className={styles.step}>
      {top}
      <p>Your answers are saved, and your plan is ready.</p>
      {view?.profile && <p>{sayMaayaSpeaks(view.profile.language.code)} You can change this in Settings.</p>}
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
      {data && !hasPlan && (
        <PlanTalk data={data} canCallLive={canCallLive} {...wishes} onSave={() => void wishes.save()} onKeep={wishes.keep} onCall={() => {
          if (allowsCalls) return live.start();
          setWantsTalk(true);
          setAsking(true);
        }} />
      )}
      {isLater && <p role="status">You can add your plan later in Settings.</p>}
      {view && (
        <Card aria-labelledby="calls" className={styles.last}>
          <h2 id="calls">May Maaya call you?</h2>
          {allowsCalls ? <p>Yes, she may call you. You can change this in Settings.</p> : (
            <>
              <p>Maaya is your AI gym buddy. She calls you before and after a workout.</p>
              <p>Her calls ring here in the app, so she needs no phone number.</p>
              <div role="status">{saidNo && <p>No calls. You can change this in Settings.</p>}</div>
              <Button onClick={() => setAsking(true)}>Allow calls</Button>
            </>
          )}
          {allowsCalls && <DeviceSteps />}
        </Card>
      )}
      <div className={styles.actions}><Button onClick={onDone}>Begin</Button></div>
      <CallsConsent open={isAsking} onClose={() => { setAsking(false); setWantsTalk(false); }} onSaved={(consents) => view && setView({ ...view, consents })}
        onAnswer={(granted) => { 
          setSaidNo(!granted);
          setAsking(false);
          setWantsTalk(false);
          if (granted && wantsTalk) live.start();
        }} />
    </div></main>
  );
}
