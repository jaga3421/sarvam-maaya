import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Command } from "@/contracts/commands";
import type { Id } from "@/domain/types";
import { listenForPieces } from "@/live/listen";
import { say } from "@/live/say";
import { unlockSound } from "@/live/sound";
import { ApiError } from "../api";
import { useApi } from "../useApi";

/** These act at once, whatever has changed on the screen since they were said. */
const ALWAYS: readonly Command[] = ["stop", "hurts", "left"];
const MOST_AT_ONCE = 2;
/** So many failures one after the other, and the buttons are the better way. */
const MOST_FAILURES = 3;

const TROUBLE = {
  refused: "Microphone is off. Use the buttons.",
  /** After another try, so that somebody can see that it did try. */
  still: "Still blocked. Allow the microphone in the settings of your browser or phone, then try again.",
  broken: "Hands-free stopped working. Use the buttons.",
  service: "Hands-free does not work now. Use the buttons.",
  today: "That was all for hands-free today. Use the buttons.",
};

/** Speech, and what was on the screen when it began. */
interface Piece { sound: Blob; saidIn: string }

interface Options {
  workoutId: Id;
  /** Something else has the screen, such as a sheet. The microphone is off until it is gone. */
  isBlocked: boolean;
  /** Changes with what is on the screen. A "done" that was meant for the set before does nothing. */
  view: string;
  /** Does it, and returns what to show. `isSpoken` when it is an answer that somebody on the floor has to hear. */
  onCommand: (command: Command, saidIn: string) => { text: string; isSpoken?: boolean };
}

export interface HandsFree {
  isOn: boolean;
  isListening: boolean;
  /** What happened last, or why it is off. */
  text: string;
  /** It cannot work. `again`: another try can help. */
  trouble: "again" | "over" | null;
  turn: (isOn: boolean) => void;
}

/** Listens for the commands while the switch is on, the page can be seen and nobody speaks to the person. */
export function useHandsFree({ workoutId, isBlocked, view, onCommand }: Options): HandsFree {
  const api = useApi();
  const [isOn, setOn] = useState(false);
  const [isVisible, setVisible] = useState(true);
  const [isListening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [trouble, setTrouble] = useState<HandsFree["trouble"]>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const isActive = isOn && isVisible && !isBlocked;
  const isQuiet = answer === null;
  /** Belongs to one time of being active. What was said before the switch went off must not act afterwards. */
  const asking = useRef<AbortController | null>(null);
  const atOnce = useRef(0);
  const failures = useRef(0);
  /** One more piece, for when two are on their way. It may be the "stop". */
  const waiting = useRef<Piece | null>(null);

  const hasTried = useRef(false);
  const turnOff = (why: keyof typeof TROUBLE) => {
    setOn(false);
    setText(TROUBLE[why === "refused" && hasTried.current ? "still" : why]);
    setTrouble(why === "today" ? "over" : "again");
  };
  const turn = (next: boolean) => {
    unlockSound();   // inside the tap
    failures.current = 0;
    hasTried.current = next && trouble !== null;
    setText("");
    setTrouble(null);
    setOn(next);
  };

  // Whoever has refused the microphone already does not get an offer that cannot work.
  useEffect(() => {
    let isShown = true;
    navigator.permissions?.query({ name: "microphone" as PermissionName }).then(({ state }) => {
      if (!isShown || state !== "denied") return;
      setText(TROUBLE.refused);
      setTrouble("again");
    }, () => {});
    return () => {
      isShown = false;
    };
  }, []);

  useEffect(() => {
    const look = () => setVisible(document.visibilityState === "visible");
    const hide = () => setVisible(false);
    look();
    document.addEventListener("visibilitychange", look);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", look);
    };
  }, []);

  useEffect(() => {
    if (!isActive) return;
    const mine = (asking.current = new AbortController());
    return () => {
      mine.abort();
      waiting.current = null;
      setAnswer(null);
    };
  }, [isActive]);

  const act = useEffectEvent((command: Command, saidIn: string) => {
    if (saidIn !== view && !ALWAYS.includes(command)) return;
    const { text: reply, isSpoken } = onCommand(command, saidIn);
    setText(reply);
    if (isSpoken) setAnswer(reply);
  });
  const ask = useEffectEvent(async ({ sound, saidIn }: Piece) => {
    const signal = asking.current?.signal;
    if (!signal || signal.aborted) return;
    try {
      const { command } = await api.sendPiece(workoutId, sound, signal);
      failures.current = 0;
      if (command && !signal.aborted) act(command, saidIn);
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ApiError && error.code === "RATE_LIMITED") turnOff("today");
      else if (++failures.current >= MOST_FAILURES) turnOff("service");
    }
  });
  const send = useEffectEvent(async (piece: Piece) => {
    if (atOnce.current >= MOST_AT_ONCE) {
      waiting.current ??= piece;
      return;
    }
    atOnce.current++;
    for (let next: Piece | null = piece; next; ) {
      await ask(next);
      next = waiting.current;
      waiting.current = null;
    }
    atOnce.current--;
  });
  const viewNow = useEffectEvent(() => view);
  const fail = useEffectEvent((error: unknown) => turnOff(error instanceof DOMException && ["NotAllowedError", "NotFoundError"].includes(error.name) ? "refused" : "broken"));

  useEffect(() => {
    if (!isActive || !isQuiet) return;
    const stop = new AbortController();
    void listenForPieces(stop.signal, () => viewNow(), (sound, saidIn) => void send({ sound, saidIn }), () => setListening(true))
      .catch((error: unknown) => !stop.signal.aborted && fail(error));
    return () => {
      stop.abort();
      setListening(false);
    };
  }, [isActive, isQuiet]);

  // The microphone is off while the phone speaks, or it would hear itself.
  useEffect(() => {
    if (answer === null) return;
    const stop = new AbortController();
    void say(answer, stop.signal).then(() => !stop.signal.aborted && setAnswer(null));
    return () => stop.abort();
  }, [answer]);

  return { isOn, isListening, text, trouble, turn };
}
