"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import type { WorkoutView } from "@/contracts/calls";
import { TALK_TEXT } from "@/domain/notices";
import type { Id } from "@/domain/types";
import { CallsConsent } from "../consent/CallsConsent";
import { useHome } from "../home/useHome";
import { PainAdvice } from "../pain/PainAdvice";
import { type Pain, PainQuestions } from "../pain/PainQuestions";
import { ReportNote } from "../pain/ReportNote";
import { URGENT } from "../pain/seen";
import { sendPain, soon } from "../pain/send";
import { resumeUnsent } from "../unsent";
import { useApi } from "../useApi";
import { clearProgress, hasKeptSets } from "../workout/storage";
import { Bubble } from "./Bubble";
import { LiveTalk } from "./LiveTalk";
import { ProposalCard, type ProposalNews } from "./ProposalCard";
import { TalkMic } from "./TalkMic";
import { FIRST_CARD, greetingOf, isOpen, type Told, type Turn, type Wants } from "./turns";
import { useLiveTalk } from "./useLiveTalk";
import { useTalk } from "./useTalk";
import styles from "./talk.module.css";

const CHIPS = ["Log my workout", "Change my time", "What do I do today?"];
/** The call after the workout rings about 10 seconds after a save. Later than this it is another one. */
const RING_MS = 60_000;
const ENDS = { log: "Saved ✓", move: "Moved ✓", skip: "Skipped ✓", call: "Calling ✓" };

/** The chat with Maaya. The person talks, and she answers in words, with her voice and with cards. */
export function Talk({ owner, wants, canCallLive = false }: { owner: string; wants: Wants; /** The agent for a live talk is set up. */ canCallLive?: boolean }) {
  const api = useApi();
  const router = useRouter();
  const { home, problem, isRetrying, retry, refresh, accept, urgentCall, closeUrgent } = useHome();
  useEffect(() => resumeUnsent(owner, accept), [owner, accept]);
  const [workouts, setWorkouts] = useState<Record<Id, WorkoutView>>({});
  const [hasChips, setChips] = useState(false);
  const [pain, setPain] = useState<Pain | null>(null);
  /** The question about pain that was put away without an answer. */
  const [closedAsk, setClosedAsk] = useState<Told | null>(null);
  const [isReporting, setReporting] = useState(false);
  const [isLeaving, setLeaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  /** The workout of yesterday that the talk is about. Without one the server takes today's. */
  const [about, setAbout] = useState<Id | null>(null);
  const meter = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  const { state, dispatch, isFree, isMuted, tap, choose, mute, stopSound, retry: sendAgain, answerPain } =
    useTalk(about, (level) => meter.current?.style.setProperty("--level", level.toFixed(2)));
  /** Whether the person was resting when the live talk began. */
  const [restBefore, setRestBefore] = useState<{ until: string | null } | null>(null);
  const [isAskingConsent, setAskingConsent] = useState(false);
  const live = useLiveTalk({ refresh, onLevel: (level) => meter.current?.style.setProperty("--level", level.toFixed(2)) });
  const callLive = () => {
    if (!home) return;
    stopSound();
    setRestBefore({ until: home.restUntil });
    live.start();
  };
  const { turns, step, off, trouble, ask, log } = state;

  const greet = useEffectEvent(async () => {
    const yesterdayId = wants === "yesterday" ? home?.toConfirm?.id : undefined;
    const yesterday = yesterdayId ? await api.getWorkout(yesterdayId).catch(() => null) : null;
    if (yesterday) {
      setAbout(yesterday.id);
      setWorkouts((all) => ({ ...all, [yesterday.id]: yesterday }));
    }
    const { hasChips: withChips, ...first } = greetingOf(home!, wants, yesterday, hasKeptSets);
    setChips(withChips);
    dispatch({ type: "maaya", ...first });
  });
  const isLoaded = home !== null;
  const isGreeted = useRef(false);
  useEffect(() => {
    if (!isLoaded || isGreeted.current) return;
    isGreeted.current = true;
    void greet();
  }, [isLoaded]);

  // A card shows the names and the plan of its workout.
  const open = turns.findLast(({ card }) => card?.state === "open");
  const proposal = open?.card?.proposal;
  const needed = proposal && "workoutId" in proposal ? proposal.workoutId : null;
  const isMissing = needed !== null && !workouts[needed];
  useEffect(() => {
    if (!needed || !isMissing) return;
    let isShown = true;
    const get = () => api.getWorkout(needed).then((workout) => isShown && setWorkouts((all) => ({ ...all, [needed]: workout })), () => {});
    void get();
    const timer = setInterval(() => void get(), 5_000);
    return () => {
      isShown = false;
      clearInterval(timer);
    };
  }, [api, needed, isMissing]);

  const isAskShown = ask !== null && closedAsk !== ask.told;

  // The newest words are always in view.
  const isWaiting = step === "thinking";
  useEffect(() => {
    if (turns.length > 0) window.scrollTo(0, document.documentElement.scrollHeight);
    // A tapped button can be gone with its card.
    if (document.activeElement === document.body) main.current?.focus({ preventScroll: true });
  }, [turns, isWaiting, isMissing]);

  const ringing = home?.activeCall?.state === "ringing" ? home.activeCall : null;
  const openRing = useEffectEvent((id: Id) => {
    if (isFree && !live.isOn && savedAt !== null && Date.now() - savedAt < RING_MS) window.location.assign(`/app/live?call=${id}`);
  });
  const ringId = ringing?.kind === "post_workout" ? ringing.id : null;
  useEffect(() => {
    if (ringId) openRing(ringId);
  }, [ringId, isFree]);

  // Only an urgent report starts a rest, so the coach has saved one in the live talk. What to do shows at once, while she may
  // still be saying it.
  const hasNewRest = restBefore !== null && !restBefore.until && !!home?.restUntil;
  const shownPain = pain ?? (urgentCall || hasNewRest ? URGENT : null);
  if (shownPain) {
    const today = home?.plan.today.workout;
    const canStop = !shownPain.urgent && !about && today && isOpen(today.state) && today.state !== "in_progress";
    return (
      <PainAdvice
        pain={shownPain}
        onStop={canStop ? async () => {
          const { home: next } = await api.decide(today.id, { action: "skip" });
          accept(next);
          dispatch({ type: "dropCards" });
        } : null}
        onClose={() => {
          setPain(null);
          setRestBefore(null);
          if (!live.isOn) live.close();
          if (urgentCall) closeUrgent();
          void refresh();
        }}
      />
    );
  }

  if (live.call) {
    return (
      <LiveTalk
        call={live.call} when={home?.next?.when ?? null} meter={meter}
        onMute={live.toggleMute} onHangUp={live.hangUp} onAgain={callLive} onClose={live.close}
      />
    );
  }

  const report = async (told: Pain) => {
    const { draft, workoutId } = ask!.told;
    setReporting(true);
    stopSound();
    const id = about ?? workoutId ?? home?.plan.today.workout?.id ?? null;
    const sent = sendPain(owner, { ...told, source: "log" }, id, () => void refresh());
    if (told.urgent) {
      if (id) clearProgress(id);
      dispatch({ type: "dropCards" });
      dispatch({ type: "maaya", text: "Rest now. Your health comes first." });
    } else {
      await soon(sent);
      const first = draft?.entries.length && workoutId && !log
        ? { text: FIRST_CARD, proposal: { kind: "log" as const, workoutId, entries: draft.entries, felt: draft.felt } } : null;
      dispatch({ type: "maaya", ...(first ?? { text: "Thank you for telling me. What do you want to do now?" }) });
    }
    dispatch({ type: "painAnswered" });
    setReporting(false);
    setPain(told);
  };
  const nothingHurts = () => {
    const { told } = ask!;
    stopSound();
    dispatch({ type: "painAnswered" });
    answerPain(told);
  };

  const onDone = (turn: Turn, news: ProposalNews) => {
    dispatch({ type: "card", id: turn.id, state: "done" });
    accept(news.home);
    const isLogged = news.kind === "logged";
    if (isLogged) setSavedAt(Date.now());
    dispatch({ type: "maaya", text: news.text, ...(isLogged && !news.home.callsConsent && { proposal: { kind: "call", call: "post_workout" } }) });
  };
  const hasUnsaved = proposal?.kind === "log" && (state.unknown.length > 0 || log?.entries.some(({ sets }) => sets.length > 0) === true);

  return (
    <main ref={main} tabIndex={-1} className={styles.talk}>
      <div className={styles.top}>
        <Link
          href="/app/home" className={styles.link}
          onClick={(event) => {
            if (!hasUnsaved) return;
            event.preventDefault();
            setLeaving(true);
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>Back
        </Link>
        <h1>Maaya</h1>
        <button type="button" className={styles.link} onClick={mute}>Sound {isMuted ? "off" : "on"}</button>
        {canCallLive && home && (
          <button type="button" className={`${styles.link} ${styles.live}`} disabled={!isFree} onClick={() => (home.callsConsent ? callLive() : setAskingConsent(true))}>
            Call live
          </button>
        )}
      </div>
      <div role="alert" className={styles.alert}>
        {ringing && <p className={styles.ringing}>Maaya is calling <a href={`/app/live?call=${ringing.id}`}>Answer</a></p>}
      </div>
      <ReportNote />
      {!home && (problem ? <ErrorNote error={problem} onRetry={isRetrying ? undefined : retry} /> : <Skeleton height="6rem" />)}

      <div role="log" aria-live="polite" aria-label="Talk with Maaya" className={styles.log}>
        {turns.map((turn) => (
          <div key={turn.id} className={styles.turn}>
            <Bubble who={turn.who}>
              {turn.text}
              {turn.moves && <ul>{turn.moves.map(({ name, target }) => <li key={name}><span>{name}</span> <span>{target}</span></li>)}</ul>}
            </Bubble>
            {turn.card?.state === "open" && (
              <ProposalCard
                proposal={turn.card.proposal}
                workout={"workoutId" in turn.card.proposal ? workouts[turn.card.proposal.workoutId] ?? null : null}
                onDone={(news) => onDone(turn, news)}
                onGone={() => dispatch({ type: "card", id: turn.id, state: "gone" })}
                onChange={(next, unknown) => dispatch({ type: "log", log: next, unknown })}
              />
            )}
            {turn.card?.state === "old" && <p className={styles.ended}>Changed</p>}
            {turn.card?.state === "done" && <p className={styles.ended}>{ENDS[turn.card.proposal.kind]}</p>}
          </div>
        ))}
        {isWaiting && <Bubble who="maaya" isWaiting>{null}</Bubble>}
      </div>
      {ask && !isAskShown && <Button tone="plain" onClick={() => setClosedAsk(null)}>Answer the question</Button>}
      {hasChips && turns.length === 1 && (
        <div className={styles.chips}>
          {CHIPS.map((words) => <Button key={words} tone="plain" disabled={!isFree || off === "today"} onClick={() => choose(words)}>{words}</Button>)}
        </div>
      )}
      {turns.length === 1 && <p className={styles.soft}>{TALK_TEXT}</p>}

      <TalkMic
        step={step} off={off} trouble={trouble} meter={meter} typing={about ? "/app/live?log=yesterday" : "/app/live?log=1"}
        onTap={tap} onQuiet={stopSound} onRetry={sendAgain}
      />

      <Sheet keepHistory open={isAskShown} title="Did something hurt?" onClose={() => setClosedAsk(ask?.told ?? null)}>
        {ask && (
          <>
            <PainQuestions guess={ask.guess} onReport={report} />
            <Button tone="quiet" disabled={isReporting} onClick={nothingHurts}>No, nothing hurts</Button>
          </>
        )}
      </Sheet>
      <Sheet keepHistory open={isLeaving} title="Leave without saving your sets?" onClose={() => setLeaving(false)}>
        <Button onClick={() => setLeaving(false)}>Stay</Button>
        <Button tone="danger" onClick={() => router.push("/app/home")}>Leave</Button>
      </Sheet>
      <CallsConsent
        open={isAskingConsent}
        onClose={() => setAskingConsent(false)}
        onAnswer={(granted) => {
          setAskingConsent(false);
          if (granted) callLive();
        }}
      />
    </main>
  );
}
