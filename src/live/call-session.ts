import type { AnswerRequest, CallTicket, FinishRequest } from "@/contracts/calls";
import { LIMITS } from "@/domain/limits";
import type { CallOutcome } from "@/domain/types";
import { unlessAborted } from "./abort";
import { callWords } from "./call-words";
import type { CallEngine, EngineEvents } from "./engines/types";

export interface Ending { by: FinishRequest["by"]; outcome?: CallOutcome; /** Why the call never started. */ problem?: unknown }

export interface SessionHost {
  answer(body: AnswerRequest): Promise<CallTicket>;
  connected(interactionId?: string): Promise<unknown>;
  /** Takes over the end of the call, and sends it until the server has it. Twice must be safe. */
  finish(body: FinishRequest): void;
  /** Null when this page has no engine of that kind. Loading its file may fail or take long. */
  engineFor(ticket: CallTicket): CallEngine | null | Promise<CallEngine | null>;
}

export interface SessionEvents extends Pick<EngineEvents, "state" | "line" | "level" | "changed"> {
  /** The call runs with this ticket. */
  live(ticket: CallTicket): void;
  /** The time is nearly up. */
  wrapUp(): void;
  /** Exactly once, also when the call never started. */
  over(ending: Ending): void;
}

export interface CallSession {
  /** `told` is what the person said on the screen, for an engine that does not know it. */
  hangUp(told?: CallOutcome): void;
  /** The page is going away. */
  leave(): void;
}

/**
 * One answered call from start to end: finds an engine that works, keeps the time, and finishes once.
 * `stop` is made in the tap on Answer. The session aborts it, and then no engine can begin or go on.
 */
export function startSession(host: SessionHost, mic: AnswerRequest["mic"], on: SessionEvents, stop: AbortController): CallSession {
  let engine: CallEngine | null = null;
  let isAnswered = false;
  let seconds = 0;
  let connectedAt = 0;
  let ending: Ending | null = null;
  let isSent = false;
  let cause: "timeout" | null = null;
  let toldHere: CallOutcome | undefined;
  /** Only of a live call. The answers to the script are taps. */
  let words: ReturnType<typeof callWords> | null = null;
  const timers: ReturnType<typeof setTimeout>[] = [];

  const send = () => {
    if (!ending || isSent || !isAnswered) return;
    isSent = true;
    const { by, outcome } = ending;
    const transcript = words?.get() ?? [];
    host.finish({ by, seconds, ...(outcome && { outcome: outcome as FinishRequest["outcome"] }), ...(transcript.length > 0 && { transcript }) });
  };
  const close = (how: Ending) => {
    if (ending) return;
    ending = how;
    seconds = connectedAt ? Math.round((Date.now() - connectedAt) / 1000) : 0;
    timers.forEach(clearTimeout);
    on.over(how);
    send();
  };

  const run = async () => {
    // The reply can get lost after the call was answered. The server knows a repeat and gives the same call.
    const answer = (body: AnswerRequest) => host.answer(body).catch((error: { retryable?: boolean }) => {
      if (!error.retryable || ending) throw error;
      return host.answer(body);
    });
    let ticket = await answer({ mic });
    isAnswered = true;
    for (;;) {
      // Hung up while the answer was on its way. The server has a running call now, so it must hear the end.
      if (ending) return send();
      const current = ticket;
      const { maxSeconds } = current;
      const said = current.engine === "voice_agent" ? callWords() : null;
      words = said;
      try {
        // Without waiting for the file: a person who leaves or goes offline now must not get a call later.
        engine = await unlessAborted(stop.signal, Promise.resolve(host.engineFor(current)));
        if (!engine) throw new Error("No engine for this ticket");
        await engine.start(current, {
          ...on,
          line(line) {
            said?.add(line);
            on.line(line);
          },
          connected(interactionId) {
            connectedAt = Date.now();
            on.live(current);
            // Only bookkeeping: the call goes on without it.
            void host.connected(interactionId).catch(() => {});
            timers.push(
              setTimeout(() => on.wrapUp(), (maxSeconds - LIMITS.wrapUpSeconds) * 1000),
              setTimeout(() => {
                cause = "timeout";
                void engine?.stop();
              }, maxSeconds * 1000),
            );
          },
          ended: ({ by, outcome }) => close({ by: cause ?? by, outcome: outcome ?? toldHere }),
        }, stop.signal);
        return;
      } catch (error) {
        if (ending) continue;
        if (current.engine === "scripted") throw error;
        // The engine found out that the microphone does not work.
        const isMic = (error as { reason?: unknown } | null)?.reason === "mic";
        ticket = await answer({ mic: isMic ? "missing" : mic, fallbackFrom: current.engine });
      }
    }
  };
  run().catch((problem: unknown) => close({ by: "error", problem }));

  return {
    hangUp(told) {
      toldHere = told;
      stop.abort();
      // The engine reports its own end. Before there is one, this is the end.
      if (!connectedAt) close({ by: "user" });
    },
    leave() {
      // Stopping sends the finish at once, together with what the person has answered so far.
      if (!ending) this.hangUp();
      // The reply to the answer may never be read here, but the server may have a running call.
      if (!isAnswered) host.finish({ by: "user", seconds: 0 });
    },
  };
}
