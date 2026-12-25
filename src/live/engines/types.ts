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
  /** Rejects only before `connected`. When `stop` comes first, it resolves and `ended` says the user did it. */
  start(ticket: CallTicket, on: EngineEvents): Promise<void>;
  setMuted(muted: boolean): void;
  stop(): Promise<void>;
}
