"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import type { WorkoutCard, WorkoutView } from "@/contracts/calls";
import type { Id } from "@/domain/types";
import { unlockSound } from "@/live/sound";
import { Log } from "../log/Log";
import { Saved } from "../log/Saved";
import { PainAdvice } from "../pain/PainAdvice";
import { type Pain, PainQuestions } from "../pain/PainQuestions";
import { URGENT } from "../pain/seen";
import { sendPain } from "../pain/send";
import { STILL_SAVING, STOPPED_TITLE, type Stopped, useStopped } from "../stopped";
import { resumeUnsent } from "../unsent";
import { useApi } from "../useApi";
import type { DoneSets } from "../workout/progress";
import { StartWorkout } from "../workout/StartWorkout";
import { hasKeptSets } from "../workout/storage";
import { Workout } from "../workout/Workout";
import { CallCoach, GoHome } from "./actions";
import { CallView } from "./CallView";
import { Coach } from "./Coach";
import { Ended } from "./Ended";
import { opensInChat } from "./finish";
import { Incoming } from "./Incoming";
import styles from "./live.module.css";
import { canTrain, type Wants } from "./state";
import { isPickedUp } from "./picked-up";
import { PickTime } from "./PickTime";
import { useAdvice, useAnswered, useNoCall } from "./phone-call";
import { decisionWord, useCall } from "./useCall";
import { useLive } from "./useLive";

interface Props { owner: string; callId: Id | null; wants: Wants; /** Where the person lives. */ timeZone: string; wantsHandsFree?: boolean }

/**
 * One page for the ring, the call and what comes after it. Its address never changes, because an installed iPhone
 * app may then ask for the microphone again. So nothing in here may use the router, a Link or the history.
 */
export function Live({ owner, callId, wants, timeZone, wantsHandsFree = false }: Props) {
  const api = useApi();
  useEffect(() => resumeUnsent(owner), [owner]);
  const { state, dispatch, load, urgentCall, closeUrgent, isStopped } = useLive(callId, wants);
  const call = "call" in state ? state.call : state.view === "log" ? (state.after ?? null) : null;
  const meter = useRef<HTMLDivElement>(null);
  const reload = () => void load(call?.id ?? null);
  const { talk, answer, choose, hurts, toggleMute, hangUp, answerQuestion } = useCall({ owner, call, dispatch, reload, meter });
  const ringing = state.view === "incoming" ? state.call : null;
  const { isAnswered, use } = useAnswered(ringing?.id ?? null);
  const answerAtOnce = useEffectEvent(() => {
    use();
    if (ringing) answer(ringing);
  });
  useEffect(() => {
    if (isAnswered) answerAtOnce();
  }, [isAnswered]);
  const ringingId = ringing?.id ?? null;
  useEffect(() => {
    if (ringingId && isPickedUp(ringingId)) answerAtOnce();
  }, [ringingId]);
  // Another call can ring here than the one that the person answered. That one has to be tapped, on an unlocked phone.
  const mayBegin = ["loading", "connecting", "call"].includes(state.view) || (state.view === "incoming" && isAnswered !== false);
  useNoCall(callId, !mayBegin);
  const [pain, setPain] = useState<Pain | null>(null);
  const [stoppedCall, setStoppedCall] = useState<Id | null>(null);
  /** The scripted call that was left for another try at a live one. */
  const [leftCall, setLeftCall] = useState<Id | null>(null);
  // An urgent report that the coach saved. The call goes on behind it, because the coach may still be speaking.
  const [seenCall, setSeenCall] = useState<Id | null>(null);
  const byVoice = call?.pain?.urgent && call.id !== stoppedCall && call.id !== seenCall ? call.pain : null;
  const shown = pain?.urgent ? pain : byVoice ?? (urgentCall ? URGENT : pain);
  // The questions too: they stay when the call ends, and lead to the advice.
  const advice = useAdvice(shown !== null || talk.asking === "pain");
  const stopped = useStopped(owner, "call" in state ? state.call.workout.id : "workout" in state ? state.workout?.id : undefined);
  const isStoppedHere = !!call && (stoppedCall === call.id || call.pain?.urgent === true);

  const refresh = async (id: Id) => {
    const now = await api.getCall(id);
    dispatch({ type: "refreshed", call: now.call, home: now.home });
  };

  const report = async (told: Pain) => {
    const { id } = call!;
    if (told.urgent) {
      setStoppedCall(id);
      dispatch({ type: "stopped" });
    }
    // The report changes the plan, and the call may be over by now, so the page reads it again.
    const saved = sendPain(owner, { ...told, source: "call" }, call!.workout.id, () => void refresh(id).catch(() => {}));
    // Urgent advice does not wait for the connection.
    if (!told.urgent) await saved;
    setPain(told);
    answerQuestion({ pain: told });
  };
  const canStop = call && ["planned", "confirmed"].includes(call.workout.state);
  const stop = async () => {
    await api.decide(call!.workout.id, { action: "skip" });
    dispatch({ type: "stopped" });
    await refresh(call!.id);
  };

  const tryLive = (id: Id) => {
    // This tap also lets the next ring make a sound.
    unlockSound();
    setLeftCall(id);
    hangUp();
  };

  /**
   * The sets are checked in the chat, or in the log here: see finish.ts. The chat takes the place of this page in the
   * history: going back would only finish the same workout again.
   */
  const finish = (workout: WorkoutView, done: DoneSets, isHurt: boolean) => {
    const now = new Date().toISOString();
    if (opensInChat({ workout, done, isHurt, isOnline: navigator.onLine, isKept: hasKeptSets(workout.id), now, timeZone })) window.location.replace("/app/talk?log=today");
    else dispatch({ type: "log", workout, done });
  };

  const train = (workout: WorkoutView) => dispatch({ type: "train", workout });

  if (shown) {
    const close = () => {
      setPain(null);
      if (!shown.urgent) return;
      if (call) setSeenCall(call.id);
      closeUrgent(call?.id);
    };
    return <PainAdvice key={shown.urgent ? "urgent" : "mild"} pain={shown} onClose={() => advice.close(close)} onStop={canStop ? stop : null} />;
  }

  // Beside the views and not in one of them: the call can end while someone answers these questions.
  return (
    <>
      {view()}
      <Sheet keepHistory open={talk.asking === "pain"} title="Something hurts" onClose={() => answerQuestion(null)}>
        {talk.asking === "pain" && <PainQuestions onReport={report} />}
      </Sheet>
    </>
  );

  /** Stopped, but the server may still offer it. The workout and the log say it in their own words where it happened. */
  function isHeldBack() {
    if (isStopped && ["workout", "log", "idle"].includes(state.view)) return true;
    if (stopped === "no") return false;
    if (state.view === "ended") return !isStoppedHere;
    if (state.view === "workout" || state.view === "log") return stopped !== "mine";
    return state.view === "idle" || state.view === "incoming";
  }

  function view() {
    if (isHeldBack()) return <HeldBack stopped={stopped} />;
    switch (state.view) {
      case "loading":
        return (
          <main className={styles.after} aria-busy="true">
            <Skeleton height="3rem" />
            <Skeleton height="14rem" />
          </main>
        );
      case "failed":
        return (
          <main className={styles.after}>
            <FocusHeading>We could not load this page.</FocusHeading>
            <ErrorNote error={state.problem} onRetry={() => void load(callId, wants)} />
            <div className={styles.afterActions}>
              <GoHome />
            </div>
          </main>
        );
      case "idle":
        return <Idle workout={state.workout} note={state.note} restUntil={state.restUntil ?? null} onStart={train} />;
      case "workout":
        return <Workout owner={owner} key={state.workout.id} workout={state.workout} wantsHandsFree={wantsHandsFree} onFinish={finish} />;
      case "log":
        return (
          <Log
            key={state.workout.id}
            owner={owner}
            workout={state.workout}
            done={state.done}
            onBack={() => train(state.workout)}
            onSaved={(logged) => dispatch({ type: "logged", logged })}
          />
        );
      case "saved":
        return <Saved logged={state.logged} />;
      case "incoming":
        // Answered outside of this page, or the phone has not said yet. Either way nothing may ring here.
        if (isAnswered !== false) return <Connecting usesMic={state.call.usesMic} onHangUp={hangUp} />;
        return <Incoming key={state.call.id} call={state.call} dispatch={dispatch} onAnswer={() => answer(state.call)} />;
      case "connecting":
        return <Connecting usesMic={state.call.usesMic} onHangUp={hangUp} />;
      case "call":
        return (
          <>
            <CallView
              call={state.call} news={state.news} talk={talk} meter={meter}
              onChoose={choose} onHurts={() => void hurts()} onMute={toggleMute} onHangUp={hangUp} onTryLive={() => tryLive(state.call.id)}
            />
            <Sheet keepHistory open={talk.asking === "time"} title="Later today" onClose={() => answerQuestion(null)}>
              {talk.asking === "time" && (
                <PickTime workoutId={state.call.workout.id} onSaved={(decision) => answerQuestion({ decision: decisionWord(decision) })} />
              )}
            </Sheet>
          </>
        );
      case "ended":
        return <Ended key={`${state.call.id}${state.how}`} state={state} isStopped={isStoppedHere} isAgain={leftCall === state.call.id} reload={reload} onStart={train} />;
    }
  }
}

function Connecting({ usesMic, onHangUp }: { usesMic?: boolean; onHangUp: () => void }) {
  return (
    <main className={`${styles.dark} ${styles.incoming}`}>
      <div className={styles.who}>
        <FocusHeading>Connecting to Maaya…</FocusHeading>
        {usesMic && <p>If your browser asks for the microphone, tap Allow. Then speak when you hear her. Without a microphone you can tap your answers in a moment.</p>}
      </div>
      <Coach isRinging />
      <div className={styles.answers}>
        <button type="button" className={styles.end} onClick={onHangUp}>
          End call
        </button>
      </div>
    </main>
  );
}

function HeldBack({ stopped }: { stopped: Stopped }) {
  return (
    <main className={styles.after}>
      <FocusHeading>{STOPPED_TITLE}</FocusHeading>
      {stopped === "saving" && <p role="status" className={styles.outcome}>{STILL_SAVING}</p>}
      <div className={styles.afterActions}>
        <GoHome />
      </div>
    </main>
  );
}

function Idle({ workout, note, restUntil, onStart }: { workout: WorkoutCard | null; note: string; restUntil: string | null; onStart: (workout: WorkoutView) => void }) {
  return (
    <main className={styles.after}>
      <FocusHeading>{note ? "All set" : "No call right now"}</FocusHeading>
      {note && <Banner><p>{note}</p></Banner>}
      {restUntil && <p className={styles.outcome}>You are resting until <strong>{restUntil}</strong>.</p>}
      {workout && <p className={styles.outcome}>Workout: <strong>{workout.when}</strong></p>}
      <div className={styles.afterActions}>
        {workout && canTrain(workout) && <StartWorkout workout={workout} onStart={onStart} tone="plain" />}
        {workout && <CallCoach kind="pre_workout">Call Maaya now</CallCoach>}
        <GoHome />
      </div>
    </main>
  );
}
