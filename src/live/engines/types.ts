import type { CallTicket } from "@/contracts/calls";
import type { CallOutcome, EngineKind } from "@/domain/types";

export interface EngineEvents {
  state(state: "connecting" | "listening" | "speaking" | "thinking"): void;
  connected(interactionId?: string): void;
  line(line: { who: "coach" | "you"; text: string }): void;
  /** 0 to 1. */
  level(level: number): void;
  /** Something was saved, so refresh now. */
  changed(): void;
  /** Fires exactly once, unless `start` was rejected. */
  ended(end: { by: "user" | "coach" | "network" | "error"; reason?: string; outcome?: CallOutcome }): void;
}

export interface CallEngine {
  readonly kind: EngineKind;
  /**
   * Rejects only before `connected`. When `stop` or the signal comes first, it resolves and `ended` says the user did it.
   *
   * Make the signal in the tap that begins the call, before anything is awaited, and abort it when the page goes away.
   * It stops the call at every point, also when the engine is not loaded or not started yet, so no call can begin
   * behind a page that has gone.
   */
  start(ticket: CallTicket, on: EngineEvents, signal: AbortSignal): Promise<void>;
  setMuted(muted: boolean): void;
  /** Works at any time. An engine that was stopped before `start` never opens anything. */
  stop(): Promise<void>;
}
