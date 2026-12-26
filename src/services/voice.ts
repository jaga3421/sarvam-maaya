import type { AnswerRequest, CallCard, CallTicket } from "@/contracts/calls";
import { mostMinutes } from "@/domain/answered";
import { isDemo } from "@/domain/demo";
import { LIMIT_ZONE, LIMITS } from "@/domain/limits";
import { localDate } from "@/domain/time";
import type { CallKind, EngineKind, Id, UserDoc } from "@/domain/types";
import type { Actor, UsageStore } from "@/ports/store";
import { change, type Deps } from "./deps";

export interface VoiceDeps {
  usage: UsageStore;
  tokens: { make(): { value: string; hash: string }; hash(value: string): string };
  voice: {
    /** The agent's version. "off" when live calls are switched off, null when they are not set up for this kind of call. */
    agentFor(kind: CallKind): { version: number } | "off" | null;
    /** The most live minutes for the whole app. */
    buildMinutes: number;
  };
}

type Reason = NonNullable<CallTicket["fallbackReason"]>;

const room = ({ voice, clock }: Deps & VoiceDeps, { userId }: Actor, kind: CallKind, daily: number) => {
  const now = clock();
  return {
    userId, now, date: localDate(now, LIMIT_ZONE), minutes: mostMinutes(kind),
    caps: { daily, appDay: LIMITS.appDayVoiceMinutes, build: voice.buildMinutes, live: LIMITS.liveCalls },
  };
};

/** The live minutes that this person has in a day. */
export const dailyMinutes = (doc: UserDoc): number => (isDemo(doc) ? LIMITS.demoVoiceMinutes : LIMITS.dailyVoiceMinutes);

interface Asked {
  callId: Id; kind: CallKind; mic: AnswerRequest["mic"]; daily: number; fallbackFrom?: EngineKind;
  /** The engine the call already has. */
  was?: EngineKind;
}

/** A version means live, with its minutes reserved. Without one the script runs, and `reason` says why if the person should know. */
export async function chooseEngine(
  deps: Deps & VoiceDeps, actor: Actor, { callId, kind, mic, daily, fallbackFrom, was }: Asked,
): Promise<{ version?: number; reason?: Reason }> {
  if (fallbackFrom) return { reason: "failed" };
  if (was === "scripted") return {};
  const agent = deps.voice.agentFor(kind);
  if (agent === null) return {};
  if (agent === "off") return { reason: "off" };
  if (mic === "denied" || mic === "missing") return { reason: "mic" };
  try {
    const asked = room(deps, actor, kind, daily);
    const result = mic === "granted" ? await deps.usage.reserve({ ...asked, callId }) : await deps.usage.check(asked);
    if (result !== "ok") return { reason: result };
    return mic === "granted" ? { version: agent.version } : {};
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
    const check = (daily: number) => deps.usage.check(room(deps, actor, call.kind, daily));
    let result = await check(LIMITS.dailyVoiceMinutes);
    // Only then it matters who it is. The page asks every second, so nobody is read for nothing.
    if (result === "daily") result = await check(await change(deps, actor, (doc) => ({ doc, result: dailyMinutes(doc) })));
    return result === "ok" ? { ...call, usesMic: true } : call;
  } catch {
    return call;
  }
}
