import type { AnswerRequest, CallTicket, FinishRequest, FinishSaved } from "@/contracts/calls";
import { LIMITS } from "@/domain/limits";
import type { CallOutcome } from "@/domain/types";
import type { CallEngine, EngineEvents } from "./engines/types";

const FINISH_AGAIN_MS = 3_000;
const FINISH_TRIES = 3;

export interface Ending { by: FinishRequest["by"]; outcome?: CallOutcome; /** Why the call never started. */ problem?: unknown }

export interface SessionHost {
  answer(body: AnswerRequest): Promise<CallTicket>;
  connected(interactionId?: string): Promise<unknown>;
  finish(body: FinishRequest): Promise<FinishSaved>;
  /** Null when this page has no engine of that kind. */
  engineFor(ticket: CallTicket): CallEngine | null;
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
  hangUp(): void;
  /** The page is going away. Sends the finish if it has not arrived yet. */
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
  let isSaved = false;
  let cause: "timeout" | null = null;
  const timers: ReturnType<typeof setTimeout>[] = [];

  const send = async () => {
    if (!ending || isSaved || !isAnswered) return;
    const { by, outcome } = ending;
    await host.finish({ by, seconds, ...(outcome && { outcome: outcome as FinishRequest["outcome"] }) });
    isSaved = true;
  };
  const sendUntilSaved = async () => {
    for (let attempt = 1; !isSaved && attempt <= FINISH_TRIES; attempt++) {
      try {
        return await send();
      } catch {
        await new Promise((resolve) => setTimeout(resolve, FINISH_AGAIN_MS));
      }
    }
  };
  const close = (how: Ending) => {
    if (ending) return;
    ending = how;
    seconds = connectedAt ? Math.round((Date.now() - connectedAt) / 1000) : 0;
    timers.forEach(clearTimeout);
    on.over(how);
    void sendUntilSaved();
  };

  const run = async () => {
    // The reply can get lost after the call was answered. The server knows a repeat and gives the same call.
    let ticket = await host.answer({ mic }).catch((error: { retryable?: boolean }) => {
      if (!error.retryable || ending) throw error;
      return host.answer({ mic });
    });
    isAnswered = true;
    for (;;) {
      // Hung up while the answer was on its way. The server has a running call now, so it must hear the end.
      if (ending) return void sendUntilSaved();
      const current = ticket;
      const { maxSeconds } = current;
      engine = host.engineFor(current);
      try {
        if (!engine) throw new Error("No engine for this ticket");
        await engine.start(current, {
          ...on,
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
          ended: ({ by, outcome }) => close({ by: cause ?? by, outcome }),
        }, stop.signal);
        return;
      } catch (error) {
        if (ending) continue;
        if (current.engine === "scripted") throw error;
        ticket = await host.answer({ mic, fallbackFrom: current.engine });
      }
    }
  };
  run().catch((problem: unknown) => close({ by: "error", problem }));

  return {
    hangUp() {
      stop.abort();
      // The engine reports its own end. Before there is one, this is the end.
      if (!connectedAt) close({ by: "user" });
    },
    leave() {
      // Stopping sends the finish at once, together with what the person has answered so far.
      if (!ending) this.hangUp();
      else void send().catch(() => {});
      // The reply to the answer may never be read here, but the server may have a running call.
      if (!isAnswered) void host.finish({ by: "user", seconds: 0 }).catch(() => {});
    },
  };
}
