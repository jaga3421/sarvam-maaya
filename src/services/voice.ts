import type { AnswerRequest, CallCard, CallTicket } from "@/contracts/calls";
import { mostMinutes } from "@/domain/answered";
import { LIMIT_ZONE, LIMITS } from "@/domain/limits";
import { localDate } from "@/domain/time";
import type { CallKind, EngineKind, Id } from "@/domain/types";
import type { MarkStore } from "@/ports/marks";
import type { Actor, UsageStore } from "@/ports/store";
import type { Deps } from "./deps";

export interface VoiceDeps {
  usage: UsageStore;
  /** Only for a live talk at any time, which has no call in the document. */
  notes: MarkStore;
  tokens: { make(): { value: string; hash: string }; hash(value: string): string };
  voice: {
    /** The agent's version. "off" when live calls are switched off, null when they are not set up for this kind of call. */
    agentFor(kind: CallKind): { version: number } | "off" | null;
    /** The most live minutes for the whole app. */
    buildMinutes: number;
  };
}

type Reason = NonNullable<CallTicket["fallbackReason"]>;

export const roomFor = ({ voice, clock }: Deps & VoiceDeps, { userId }: Actor, minutes: number) => {
  const now = clock();
  return {
    userId, now, date: localDate(now, LIMIT_ZONE), minutes,
    caps: { daily: LIMITS.dailyVoiceMinutes, appDay: LIMITS.appDayVoiceMinutes, build: voice.buildMinutes, live: LIMITS.liveCalls },
  };
};

interface Asked {
  callId: Id; kind: CallKind; mic: AnswerRequest["mic"]; fallbackFrom?: EngineKind;
  /** The engine the call already has. */
  was?: EngineKind;
}

/** A version means live, with its minutes reserved. Without one the script runs, and `reason` says why if the person should know. */
export async function chooseEngine(
  deps: Deps & VoiceDeps, actor: Actor, { callId, kind, mic, fallbackFrom, was }: Asked,
): Promise<{ version?: number; reason?: Reason }> {
  if (fallbackFrom) return { reason: mic === "granted" ? "failed" : "mic" };
  if (was === "scripted") return {};
  const agent = deps.voice.agentFor(kind);
  if (agent === null) return {};
  if (agent === "off") return { reason: "off" };
  if (mic === "denied" || mic === "missing") return { reason: "mic" };
  try {
    const asked = roomFor(deps, actor, mostMinutes(kind));
    const result = mic === "granted" ? await deps.usage.reserve({ ...asked, callId }) : await deps.usage.check(asked);
    if (result !== "ok") return { reason: result };
    // Possible now, but not when it rang, so nobody was asked for the microphone. The next call can be live.
    return mic === "granted" ? { version: agent.version } : { reason: "failed" };
  } catch {
    // The counters cannot be reached, so nothing may be spent.
    return { reason: "off" };
  }
}

/** Marks a ringing call that can go live now, so that the page asks for the microphone only then. */
export async function withMic(deps: Deps & VoiceDeps, actor: Actor, call: CallCard | null): Promise<CallCard | null> {
  if (call?.state !== "ringing") return call;
  const agent = deps.voice.agentFor(call.kind);
  if (agent === null || agent === "off") return call;
  try {
    return (await deps.usage.check(roomFor(deps, actor, mostMinutes(call.kind)))) === "ok" ? { ...call, usesMic: true } : call;
  } catch {
    return call;
  }
}
