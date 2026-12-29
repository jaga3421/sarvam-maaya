import { useEffect, useEffectEvent, useRef, useState } from "react";
import { FORM_WORDS } from "@/contracts/forms";
import type { FormFields, FormPage } from "@/domain/form-fields";
import type { LanguageCode } from "@/domain/types";
import { listenForPieces } from "@/live/listen";
import { TALK } from "@/live/pieces";
import { useWakeLock } from "@/live/useWakeLock";
import { ApiError } from "../api";
import { useApi } from "../useApi";
import { spokenForm, type SpokenNews } from "./spoken-form";
import { namesAt, untouched } from "./touched";
import { type Ending, ENDINGS, endingOf, newsText } from "./words";

/** Without a word for so long, the microphone goes off. Sounds without words do not count. */
const QUIET_MS = 60_000;
/** Speech that has begun, and its answer, may take so much longer. */
const ANSWER_MS = 25_000;
/** Nobody needs so long for one page. A radio in the room would go on for ever. */
const LONGEST_MS = 300_000;
/** Longer than the time between the two taps of a double tap. */
const SETTLE_MS = 600;

/** `finishing`: the microphone is off, and the last words are still on their way into the form. */
export type VoiceStep = "ready" | "asking" | "listening" | "finishing";

interface Options {
  page: FormPage;
  language: LanguageCode;
  timeZone: string;
  onFields: (fields: FormFields) => FormFields;
  onUrgent: () => void;
  onLevel: (level: number) => void;
}

/** One time of listening, from a tap until all its words are in the form. */
interface Session {
  /** Turns the microphone off. */
  stop: AbortController;
  /** Just before that, when what the person is still saying counts. */
  finish: AbortController;
  /** Nothing of it may act any more. */
  drop: AbortController;
  idle: () => Promise<void>;
  /** Why the microphone went off, when it was not a tap. */
  why?: Ending;
}

/**
 * Listens from a tap until the next one, and fills the form at each short pause. The microphone also goes off when it is
 * quiet, and when the page is hidden or left.
 */
export function useFormVoice(options: Options) {
  const api = useApi();
  const [step, setStep] = useState<VoiceStep>("ready");
  /** Words are on their way into the form. */
  const [isWriting, setWriting] = useState(false);
  const [news, setNews] = useState("");
  const session = useRef<Session | null>(null);
  /** When there were words last, and whether a sound since then has no answer yet. */
  const talk = useRef({ at: 0, isOpen: false });
  /** What the person fills in by hand while they talk is theirs. */
  const touched = useRef(new Set<string>());
  const tappedAt = useRef(0);
  useWakeLock(step === "listening");

  /** A session lives longer than one drawing of the page, and has to use what the page says now. */
  const now = useRef(options);
  useEffect(() => void (now.current = options));

  const end = async (mine: Session, why?: Ending) => {
    if (session.current !== mine || mine.stop.signal.aborted) return;
    if (why === undefined || why === "quiet" || why === "long") mine.finish.abort();
    mine.why = why;
    mine.stop.abort();
    setStep("finishing");
    if (why) setNews(ENDINGS[why]);
    await mine.idle();
    if (mine.drop.signal.aborted) return;
    session.current = null;
    setWriting(false);
    setStep("ready");
  };

  const tell = (mine: Session, told: SpokenNews) => {
    talk.current.isOpen = false;
    const free = told.kind === "fields" ? untouched(told.fields, touched.current) : {};
    const isNew = Object.keys(free).length > 0;
    const latest = told.kind === "fields" ? { ...told, fields: isNew ? now.current.onFields(free) : free } : told;
    const hasKept = told.kind === "fields" && Object.keys(free).length < Object.keys(told.fields).length;
    const text = newsText(latest, { hasKept, isOff: mine.stop.signal.aborted, why: mine.why });
    if (text) setNews(text);
    if (latest.kind === "heard") talk.current.at = Date.now();
    if (latest.kind === "over") {
      setNews(ENDINGS[latest.why]);
      void end(mine, latest.why);
    }
    if (latest.kind === "urgent") {
      setNews("");
      void end(mine, "urgent");
      now.current.onUrgent();
    }
  };

  const start = () => {
    const [stop, finish, drop] = [new AbortController(), new AbortController(), new AbortController()];
    const form = spokenForm({
      hear: (piece) => api.hearForm(now.current.language, piece, drop.signal),
      read: (said) => api.readForm({ page: now.current.page, words: said, timeZone: now.current.timeZone }, drop.signal),
      isUsedUp: (error) => error instanceof ApiError && error.code === "RATE_LIMITED",
      tell: (latest) => tell(mine, latest),
      signal: drop.signal,
      mostWords: FORM_WORDS,
    });
    const mine: Session = { stop, finish, drop, idle: form.idle };
    session.current = mine;
    touched.current = new Set();
    setNews("");
    setStep("asking");
    void listenForPieces(
      stop.signal,
      () => void (talk.current.isOpen = true),
      (piece) => {
        form.add(piece);
        setWriting(true);
        void form.idle().then(() => session.current === mine && setWriting(false));
      },
      () => {
        talk.current = { at: Date.now(), isOpen: false };
        setStep("listening");
      },
      { limits: TALK, finish: finish.signal, onLevel: (level) => now.current.onLevel(level) },
    ).catch((error: unknown) => void end(mine, endingOf(error)));
  };

  const tap = () => {
    // The second tap of a double tap was meant for what was there before.
    if (Date.now() - tappedAt.current < SETTLE_MS) return;
    tappedAt.current = Date.now();
    if (!session.current) start();
    else void end(session.current);
  };

  const endBecause = useEffectEvent((why: Ending) => {
    if (session.current) void end(session.current, why);
  });
  useEffect(() => {
    if (step !== "listening") return;
    const openedAt = Date.now();
    const timer = setInterval(() => {
      const { at, isOpen } = talk.current;
      if (Date.now() - openedAt > LONGEST_MS) endBecause("long");
      else if (Date.now() - at > QUIET_MS + (isOpen ? ANSWER_MS : 0)) endBecause("quiet");
    }, 1_000);
    return () => clearInterval(timer);
  }, [step]);
  useEffect(() => {
    if (step === "ready") return;
    const touch = (event: Event) => {
      // A button in a field, such as "More", changes it too.
      if (event.type === "input" || (event.target instanceof Element && event.target.closest("button"))) {
        namesAt(event.target).forEach((name) => touched.current.add(name));
      }
    };
    document.addEventListener("input", touch);
    document.addEventListener("click", touch);
    return () => {
      document.removeEventListener("input", touch);
      document.removeEventListener("click", touch);
    };
  }, [step]);
  useEffect(() => {
    const leave = () => endBecause("hidden");
    const look = () => document.visibilityState === "hidden" && leave();
    document.addEventListener("visibilitychange", look);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("pagehide", leave);
      session.current?.drop.abort();
      session.current?.stop.abort();
      session.current = null;
    };
  }, []);

  /** Turns the microphone off, waits until the last words are in the form, and then goes on. */
  const finish = async (then: () => void) => {
    const mine = session.current;
    if (!mine) return then();
    void end(mine);
    await mine.idle();
    if (!mine.drop.signal.aborted && mine.why === undefined) then();
  };

  return { step, isWriting, news, tap, finish };
}
