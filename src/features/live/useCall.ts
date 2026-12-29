import { type Dispatch, type RefObject, useEffect, useRef, useState } from "react";
import type { CallCard, CallTicket } from "@/contracts/calls";
import type { Choice, Effect, Step } from "@/contracts/script";
import type { Decision } from "@/domain/schedule";
import type { CallOutcome, LanguageCode } from "@/domain/types";
import { type CallSession, startSession } from "@/live/call-session";
import { ClipPlayer } from "@/live/clip-player";
import { HURTS, type ScriptedEngine, scriptedEngine } from "@/live/engines/scripted";
import type { CallEngine } from "@/live/engines/types";
import { unlockSound } from "@/live/sound";
import { useWakeLock } from "@/live/useWakeLock";
import { problemOf } from "../home/useHome";
import { sayMoved } from "../home/words";
import { sendFinish } from "../unsent";
import { askForMicrophone, letGo, type Microphone, NOT_ASKED } from "./microphone";
import { usePhoneCall } from "./phone-call";
import type { LiveEvent } from "./state";
import { useApi } from "../useApi";

type Answered = Partial<CallOutcome>;

/** Apart from the page, because the voice package is large and only a live call needs it. */
const loadLiveEngine = () => import("@/live/engines/voice-agent");

const REFRESH_MS = 3_000;
/** What was said last can be saved a moment after the call. */
const LAST_LOOK_MS = 30_000;

export interface Talk {
  /** A live coach listens. The scripted one waits for taps. */
  isLive: boolean;
  /** Of the person, while the scripted coach speaks. */
  language: LanguageCode;
  isMuted: boolean;
  startedAt: number;
  isWrappingUp: boolean;
  mic: Microphone["state"];
  fallback: CallTicket["fallbackReason"];
  step: Step | null;
  coach: string;
  you: string;
  /** What a choice has opened. */
  asking: "time" | "pain" | null;
  isActing: boolean;
  problem: string;
}
const SILENT: Talk = {
  isLive: false, language: "en", isMuted: false, startedAt: 0, isWrappingUp: false, mic: "granted", fallback: undefined, step: null, coach: "", you: "", asking: null, isActing: false, problem: "",
};

export function decisionWord(decision: Decision): NonNullable<CallOutcome["decision"]> {
  if (decision.action === "confirm") return "confirmed";
  if (decision.action === "skip") return "skipped";
  return "day" in decision.to && decision.to.day === "tomorrow" ? "tomorrow" : "later_today";
}

interface Options {
  owner: string;
  /** The call on screen, with its workout as it stands now. */
  call: CallCard | null;
  dispatch: Dispatch<LiveEvent>;
  reload: () => void;
  /** Gets the loudness of the coach as --level. */
  meter: RefObject<HTMLElement | null>;
}

/** Everything of one call that is not the page: microphone, sound, screen lock, engine, and the one finish. */
export function useCall({ owner, call, dispatch, reload, meter }: Options) {
  const api = useApi();
  const [talk, setTalk] = useState<Talk>(SILENT);
  const [isBusy, setBusy] = useState(false);
  const session = useRef<CallSession | null>(null);
  const script = useRef<ScriptedEngine | null>(null);
  const live = useRef<CallEngine | null>(null);
  const isMuted = useRef(false);
  // Replies can overtake each other. An older one must not bring back the time from before a change.
  const lastAsked = useRef(0);
  const lastShown = useRef(0);
  const stopWatching = useRef(() => {});
  const workoutId = useRef("");
  const asking = useRef<Talk["asking"]>(null);
  const settle = useRef<((result: Answered | null) => void) | null>(null);
  // Made in the tap on Answer and aborted when that call is no longer wanted. Whatever comes back later is let go at once.
  const wanted = useRef<AbortController | null>(null);
  const update = (change: Partial<Talk>) => setTalk((now) => ({ ...now, ...change }));

  useWakeLock(isBusy);
  useEffect(() => {
    if (call) workoutId.current = call.workout.id;
  }, [call]);
  // The time in which it rings is enough for the files of a live call, also on a slow phone network.
  const willBeLive = call?.state === "ringing" && call.usesMic === true;
  useEffect(() => {
    if (willBeLive) loadLiveEngine().then(({ loadVoicePackage }) => loadVoicePackage()).catch(() => {});
  }, [willBeLive]);
  // Closing the page and going back to another one both end the call. Nothing may listen or speak after that.
  useEffect(() => {
    const leave = () => {
      stopWatching.current();
      // The session aborts it too, after which it sends the finish.
      if (session.current) session.current.leave();
      else wanted.current?.abort();
      wanted.current = null;
    };
    // The browser can keep a closed page and show it again. Then an answer that never got started is old.
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", onShow);
      leave();
    };
  }, []);

  const drop = () => {
    dispatch({ type: "dropped" });
    reload();
  };

  /** Opens a question over the call and waits for its answer. */
  const ask = (what: "time" | "pain") => new Promise<Answered | null>((resolve) => {
    settle.current = resolve;
    asking.current = what;
    update({ asking: what });
  });
  const answerQuestion = (result: Answered | null) => {
    asking.current = null;
    update({ asking: null });
    settle.current?.(result);
    settle.current = null;
  };

  const refreshCall = async (callId: string, note?: string) => {
    const turn = ++lastAsked.current;
    const status = await api.getCall(callId);
    if (turn < lastShown.current) return;
    lastShown.current = turn;
    workoutId.current = status.call.workout.id;
    dispatch({ type: "refreshed", call: status.call, home: status.home, note });
    // Ended from another window. This one must not go on listening.
    if (status.call.state !== "in_call") session.current?.hangUp();
  };
  /** Looks at the call again and again, because the coach saves changes without this page. */
  const watchCall = (callId: string) => {
    let isOn = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      clearTimeout(timer);
      if (isOn) await refreshCall(callId).catch(() => {});
      clearTimeout(timer);
      if (isOn) timer = setTimeout(look, REFRESH_MS);
    };
    return {
      look,
      start() {
        isOn = true;
        timer = setTimeout(look, REFRESH_MS);
      },
      stop() {
        isOn = false;
        clearTimeout(timer);
      },
    };
  };

  const act = async (callId: string, effect: Effect): Promise<Answered | null> => {
    const refresh = (note?: string) => refreshCall(callId, note);
    switch (effect.kind) {
      case "decide": {
        const { home, ...result } = await api.decide(workoutId.current, effect.decision);
        // Another workout had to make room, which the coach does not say.
        const note = result.shifted || result.dropped ? sayMoved(result, home.timeZone) : undefined;
        // Saved. A failed refresh only leaves the card as it was.
        await refresh(note).catch(() => {});
        return { decision: decisionWord(effect.decision) };
      }
      case "pick_time": {
        const answer = await ask("time");
        if (answer) await refresh().catch(() => {});
        return answer;
      }
      case "pain":
        return ask("pain");
      case "felt":
        return { felt: effect.felt };
      case "open_log":
        // The call ends after this answer, and the log takes its place.
        dispatch({ type: "log", workout: await api.getWorkout(workoutId.current), done: null });
        return {};
    }
  };

  const connect = async ({ id }: CallCard, sound: AudioContext | null, asked: Promise<Microphone>, stop: AbortController) => {
    const mic = await asked;
    // The question can stay open for a long time. The person may have hung up or left since.
    if (stop.signal.aborted) return letGo(mic);
    let hasStarted = false;
    const watch = watchCall(id);
    session.current = startSession({
      answer: (body) => api.answer(id, body),
      connected: (interactionId) => api.connected(id, { ...(interactionId && { interactionId }) }),
      finish: (body) => sendFinish(owner, id, body, (saved) => {
        lastShown.current = ++lastAsked.current;
        dispatch({ type: "refreshed", call: saved.call, home: saved.home });
      }),
      async engineFor(ticket) {
        if (ticket.engine === "voice_agent") {
          const { voiceAgentEngine } = await loadLiveEngine();
          live.current = voiceAgentEngine();
          return live.current;
        }
        live.current = null;
        script.current = scriptedEngine({
          player: sound && new ClipPlayer(sound),
          load: async (line) => {
            const file = await api.speak(id, line);
            return file && sound ? sound.decodeAudioData(file) : null;
          },
          ...(ticket.ideasLater && { later: async () => (await api.ideas(id)).steps }),
          show: (step) => update({ step }),
          act: async (effect) => {
            update({ isActing: true, problem: "" });
            try {
              return await act(id, effect);
            } catch (error) {
              update({ problem: problemOf(error).message });
              return null;
            } finally {
              update({ isActing: false });
            }
          },
        });
        return script.current;
      },
    }, mic.state, {
      state: () => {},
      changed: () => void watch.look(),
      line: ({ who, text }) => update({ [who]: text }),
      level: (level) => meter.current?.style.setProperty("--level", level.toFixed(2)),
      live(ticket) {
        hasStarted = true;
        letGo(mic);
        watch.start();
        stopWatching.current = watch.stop;
        update({
          isLive: ticket.engine === "voice_agent", ...(ticket.engine === "scripted" && { language: ticket.language }),
          startedAt: Date.now(), fallback: ticket.fallbackReason, mic: mic.state,
        });
        dispatch({ type: "live" });
      },
      wrapUp: () => update({ isWrappingUp: true }),
      over({ by, problem }) {
        letGo(mic);
        if (live.current && hasStarted) setTimeout(watch.stop, LAST_LOOK_MS);
        else watch.stop();
        session.current = null;
        script.current = null;
        live.current = null;
        wanted.current = null;
        setBusy(false);
        // The coach can hang up, or the time can be up, while someone is telling what hurts. That question stays until
        // it is answered.
        if (asking.current !== "pain") answerQuestion(null);
        // The ring was over before the answer got there, so the server says what to show.
        if (!hasStarted && problem) drop();
        else dispatch({ type: "over", how: by === "network" || by === "error" ? "lost" : "finished" });
      },
    }, stop);
  };

  const hangUp = () => {
    if (session.current) return session.current.hangUp();
    // Still waiting for the microphone, so nobody has answered yet.
    wanted.current?.abort();
    wanted.current = null;
    setBusy(false);
    drop();
  };
  usePhoneCall(isBusy, isBusy && talk.isLive, hangUp);

  return {
    talk,
    /**
     * Call it inside the tap: browsers allow sound and ask for the microphone only then. Our Android app needs no tap,
     * and there the person has answered on the phone's own screen.
     */
    answer(ringing: CallCard) {
      // A second tap can come before the page has changed.
      if (wanted.current) return;
      const stop = new AbortController();
      wanted.current = stop;
      stopWatching.current();
      const sound = unlockSound();
      const asked = ringing.usesMic ? askForMicrophone() : Promise.resolve(NOT_ASKED);
      answerQuestion(null);
      isMuted.current = false;
      setBusy(true);
      setTalk(SILENT);
      dispatch({ type: "answered" });
      void connect(ringing, sound, asked, stop);
    },
    choose: (choice: Choice) => void script.current?.choose(choice),
    toggleMute() {
      isMuted.current = !isMuted.current;
      live.current?.setMuted(isMuted.current);
      update({ isMuted: isMuted.current });
    },
    /** "Something hurts", in both kinds of call. The live coach does not listen while the questions are open. */
    async hurts() {
      if (script.current) return script.current.choose(HURTS);
      const coach = live.current;
      if (!coach || asking.current) return;
      coach.setMuted(true);
      const told = await ask("pain");
      if (told) session.current?.hangUp({ ...told, source: "taps" });
      else coach.setMuted(isMuted.current);
    },
    hangUp,
    /** The answer to the open question, or null when it was closed without one. */
    answerQuestion,
  };
}
