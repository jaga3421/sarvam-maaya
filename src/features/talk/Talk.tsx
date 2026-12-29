"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import { TALK_TEXT } from "@/domain/notices";
import { HURT_QUESTION, sayResting } from "@/domain/talk";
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
import { FromPhoto } from "../documents/FromPhoto";
import { Bubble } from "./Bubble";
import { LiveTalk } from "./LiveTalk";
import { ProposalCard, type ProposalNews } from "./ProposalCard";
import { TalkMic } from "./TalkMic";
import { greetingOf, isOpen, type Told, type Turn, type Wants } from "./turns";
import { useLiveTalk } from "./useLiveTalk";
import { useTalk } from "./useTalk";
import { AnswerLink } from "../live/AnswerLink";
import styles from "./talk.module.css";

const [LOG, MOVE, ASK] = ["Log my workout", "Change my time", "What do I do today?"];
/** After an urgent report nothing about training is offered. */
const REST_CHIPS = ["When can I train again?"];
/** Only what can be done now, so that nobody is asked something first and refused afterwards. */
function chipsFor(home: HomeView | null): string[] {
  if (!home) return [];
  if (home.restUntil) return REST_CHIPS;
  const { plan: { today: { workout } }, next } = home;
  const canMove = next !== null && next.state !== "in_progress";
  return [...(workout && isOpen(workout.state) ? [LOG!] : []), ...(canMove ? [MOVE!] : []), ASK!];
}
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
  const [isGreeted, setGreeted] = useState(false);
  /** The workout of yesterday did not load. */
  const [isLost, setLost] = useState(false);
  const meter = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  const newest = useRef<HTMLDivElement>(null);
  const { state, dispatch, isFree, isMuted, isTalking, endTalk, tap, choose, type, mute, stopSound, retry: sendAgain, answerPain, readReported, dropCards } =
    useTalk({ workoutId: about, yesterday: home?.toConfirm?.id ?? null }, (level) => meter.current?.style.setProperty("--level", level.toFixed(2)), () => setClosedAsk(null));
  /** Whether the person was resting when the live talk began. */
  const [restBefore, setRestBefore] = useState<{ until: string | null } | null>(null);
  const [isAskingConsent, setAskingConsent] = useState(false);
  const live = useLiveTalk({ refresh, onLevel: (level) => meter.current?.style.setProperty("--level", level.toFixed(2)) });
  const callLive = () => {
    if (!home) return;
    endTalk();
    if (home.restUntil) {
      live.close();
      return dispatch({ type: "maaya", text: sayResting(home.restUntil) });
    }
    setRestBefore({ until: home.restUntil });
    live.start();
  };
  const { turns, step, off, trouble, ask, log } = state;

  const greet = useEffectEvent(async () => {
    const yesterdayId = wants === "yesterday" ? home?.toConfirm?.id : undefined;
    setLost(false);
    const yesterday = yesterdayId ? await api.getWorkout(yesterdayId).catch(() => null) : null;
    if (yesterdayId && !yesterday) return setLost(true);
    if (yesterday) {
      setAbout(yesterday.id);
      setWorkouts((all) => ({ ...all, [yesterday.id]: yesterday }));
    }
    const { hasChips: withChips, ...first } = greetingOf(home!, wants, yesterday, hasKeptSets);
    setChips(withChips);
    setGreeted(true);
    dispatch({ type: "greeting", ...first });
  });
  const isLoaded = home !== null;
  const hasBegun = useRef(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!isLoaded || hasBegun.current) return;
    hasBegun.current = true;
    void greet();
  }, [isLoaded, tries]);
  const greetAgain = () => {
    hasBegun.current = false;
    setTries(tries + 1);
  };

  // A card shows the names and the plan of its workout.
  const sets = turns.findLast(({ card }) => card?.state === "open" && card.proposal.kind === "log")?.card?.proposal;
  const needed = sets?.kind === "log" ? sets.workoutId : null;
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

  // Only an urgent report starts a rest, so the coach has saved one in the live talk. What to do shows at once, while she may
  // still be saying it.
  const hasNewRest = restBefore !== null && !restBefore.until && !!home?.restUntil;
  const shownPain = pain ?? (urgentCall || hasNewRest ? URGENT : null);
  const hasAdvice = shownPain !== null;
  const hasQuestion = ask !== null && !isAskShown;
  // The newest words are always in view, also when the advice about pain is closed.
  const isWaiting = step === "thinking";
  const isCalling = live.call !== null;
  useEffect(() => {
    if (hasAdvice || isCalling) return;
    if (turns.length > 0) window.scrollTo(0, document.documentElement.scrollHeight);
    // A tapped button can be gone with its card.
    if (document.activeElement === document.body) main.current?.focus({ preventScroll: true });
  }, [turns, isWaiting, isMissing, hasAdvice, isCalling, hasQuestion]);
  // The sheet about pain goes one step back in the history when it closes, and then the browser puts the page back where it was.
  const hadSheet = useRef(false);
  useEffect(() => {
    const isClosed = hadSheet.current && !isAskShown;
    hadSheet.current = isAskShown;
    if (!isClosed || hasAdvice) return;
    const show = () => requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, document.documentElement.scrollHeight)));
    show();
    window.addEventListener("popstate", show);
    const timer = setTimeout(() => window.removeEventListener("popstate", show), 1_000);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", show);
    };
  }, [isAskShown, hasAdvice]);
  const hadAdvice = useRef(false);
  useEffect(() => {
    if (hadAdvice.current && !hasAdvice) newest.current?.focus({ preventScroll: true });
    hadAdvice.current = hasAdvice;
  }, [hasAdvice]);

  const ringing = home?.activeCall?.state === "ringing" ? home.activeCall : null;
  const openRing = useEffectEvent((id: Id) => {
    if (isFree && !live.isOn && savedAt !== null && Date.now() - savedAt < RING_MS) window.location.assign(`/app/live?call=${id}`);
  });
  const ringId = ringing?.kind === "post_workout" ? ringing.id : null;
  useEffect(() => {
    if (ringId) openRing(ringId);
  }, [ringId, isFree]);

  const report = async (told: Pain) => {
    const { told: words } = ask!;
    setReporting(true);
    stopSound();
    const id = about ?? words.workoutId ?? home?.plan.today.workout?.id ?? null;
    const sent = sendPain(owner, { ...told, source: "log" }, id, () => void refresh());
    if (told.urgent) {
      if (id) clearProgress(id);
      dropCards();
      dispatch({ type: "maaya", text: "Rest now. Your health comes first." });
    } else {
      await soon(sent);
      void readReported(words);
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

  // Stays while the advice is shown, so that it can take its step out of the history again.
  const painSheet = (
    <Sheet open={isAskShown && !shownPain} title={HURT_QUESTION} onClose={() => setClosedAsk(ask?.told ?? null)}>
      {ask && (
        <>
          <PainQuestions guess={ask.guess} onReport={report} />
          <Button tone="quiet" disabled={isReporting} onClick={nothingHurts}>No, nothing hurts</Button>
        </>
      )}
    </Sheet>
  );

  if (shownPain) {
    const today = home?.plan.today.workout;
    const canStop = !shownPain.urgent && !about && today && isOpen(today.state) && today.state !== "in_progress";
    return (
      <>
        <PainAdvice
          pain={shownPain}
          onStop={canStop ? async () => {
            const { home: next } = await api.decide(today.id, { action: "skip" });
            accept(next);
            dropCards();
          } : null}
          onClose={() => {
            setPain(null);
            setRestBefore(null);
            if (!live.isOn) live.close();
            if (urgentCall) closeUrgent();
            void refresh();
          }}
        />
        {painSheet}
      </>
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

  const onDone = (turn: Turn, news: ProposalNews) => {
    dispatch({ type: "card", id: turn.id, state: "done" });
    accept(news.home);
    const isLogged = news.kind === "logged";
    if (isLogged) {
      // Her call after the workout may come now.
      endTalk();
      setSavedAt(Date.now());
    }
    dispatch({ type: "maaya", text: news.text, ...(isLogged && !news.home.callsConsent && { proposal: { kind: "call", call: "post_workout" } }) });
  };
  // After her first words only when nothing was asked. Later always when there is nothing to answer or to tap.
  const hasSuggestions = isGreeted && isFree && !isTalking && (turns.length > 1 || hasChips) && ask === null && !turns.some(({ card }) => card?.state === "open");
  // From a notebook or a sheet of the gym. Her answer is the same card as for spoken sets.
  const canLog = hasSuggestions && off !== "today" && (about !== null || chipsFor(home).includes(LOG!));
  const hasUnsaved = sets !== undefined && (state.unknown.length > 0 || log?.entries.some(({ sets }) => sets.length > 0) === true);

  return (
    <>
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
            <button type="button" className={`${styles.link} ${styles.live}`} disabled={!isFree} onClick={() => (home.callsConsent || home.restUntil ? callLive() : setAskingConsent(true))}>
              Call live
            </button>
          )}
        </div>
        <div role="alert" className={styles.alert}>
          {ringing && <p className={styles.ringing}>Maaya is calling <AnswerLink callId={ringing.id}>Answer</AnswerLink></p>}
        </div>
        <ReportNote />
        {!home && (problem ? <ErrorNote error={problem} onRetry={isRetrying ? undefined : retry} /> : <Skeleton height="6rem" />)}
        {isLost && <ErrorNote error={{ message: "Your workout of yesterday did not load.", retryable: true }} onRetry={greetAgain} />}

        <div role="log" aria-live="polite" aria-label="Talk with Maaya" className={styles.log}>
          {turns.map((turn, i) => (
            <div key={turn.id} ref={i === turns.length - 1 ? newest : undefined} tabIndex={-1} className={styles.turn}>
              <Bubble who={turn.who}>
                {turn.text}
                {turn.moves && <ul>{turn.moves.map(({ name, target }) => <li key={name}><span>{name}</span> <span>{target}</span></li>)}</ul>}
              </Bubble>
              {turn.card?.state === "open" && (
                <ProposalCard
                  proposal={turn.card.proposal}
                  workout={"workoutId" in turn.card.proposal ? workouts[turn.card.proposal.workoutId] ?? null : null}
                  unsavedId={hasUnsaved ? needed : null}
                  onDone={(news) => onDone(turn, news)}
                  onGone={() => dispatch({ type: "card", id: turn.id, state: "gone" })}
                  onStale={() => void refresh()}
                  onChange={(next, unknown) => dispatch({ type: "log", log: next, unknown })}
                />
              )}
              {turn.card?.state === "old" && <p className={styles.ended}>Changed</p>}
              {turn.card?.state === "done" && <p className={styles.ended}>{ENDS[turn.card.proposal.kind]}</p>}
            </div>
          ))}
          {isWaiting && <Bubble who="maaya" isWaiting>{null}</Bubble>}
        </div>
        {hasSuggestions && (
          <div className={styles.chips}>
            {chipsFor(home).map((words) => <Button key={words} tone="plain" disabled={!isFree || off === "today"} onClick={() => choose(words)}>{words}</Button>)}
          </div>
        )}
        {canLog && <FromPhoto kind="log" onDraft={(page) => page.kind === "log" && type(`I did this workout: ${page.text}`)} />}
        {turns.length <= 1 && <p className={styles.soft}>{TALK_TEXT}</p>}

        <TalkMic
          isTalking={isTalking} onEnd={endTalk} step={step} off={off} trouble={trouble} meter={meter} offersTyping={wants !== null && turns.length <= 1} typing={about ? "/app/live?log=yesterday" : "/app/live?log=1"}
          onSend={type} onTap={tap} onQuiet={stopSound} onRetry={sendAgain} isWaiting={wants === "yesterday" && !isGreeted}
          onQuestion={hasQuestion ? () => setClosedAsk(null) : null}
        />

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
      {painSheet}
    </>
  );
}
