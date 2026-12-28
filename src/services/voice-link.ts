import { DomainError } from "@/domain/errors";
import { hasLink } from "@/domain/answered";
import type { CallKind, Id } from "@/domain/types";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";

type CallSlot = "pre" | "post";
export type VoiceSlot = CallSlot | "any";
export const isVoiceSlot = (slot: unknown): slot is VoiceSlot => slot === "pre" || slot === "post" || slot === "any";

const KIND: Record<CallSlot, CallKind> = { pre: "pre_workout", post: "post_workout" };
const LINK_SECONDS = 60;

/** Uses up the one link of the call this person has just answered, and gives its ID. Throws NOT_FOUND, or CALL_CLOSED the second time. */
export function claimVoiceLink(deps: Deps, actor: Actor, slot: CallSlot): Promise<Id> {
  return change(deps, actor, (doc, { now }) => {
    const earliest = Date.parse(now) - LINK_SECONDS * 1000;
    const call = doc.calls.find((item) => item.state === "in_call" && item.engine === "voice_agent" && !item.connectedAt
      && item.kind === KIND[slot] && Date.parse(item.answeredAt ?? "") >= earliest);
    const key = call?.tokenHash;
    if (!call || !key) throw new DomainError("NOT_FOUND");
    if (hasLink(call)) throw new DomainError("CALL_CLOSED");
    const used = { ...call, events: [...call.events, { at: now, action: "link" as const, key, response: {} }] };
    return { doc: { ...doc, calls: doc.calls.map((item) => (item.id === call.id ? used : item)) }, result: call.id };
  });
}

/** Gives the claim back when no link came of it. */
export const unclaimVoiceLink = (deps: Deps, actor: Actor, callId: Id): Promise<void> =>
  change(deps, actor, (doc) => ({
    doc: { ...doc, calls: doc.calls.map((call) => (call.id === callId ? { ...call, events: call.events.filter(({ action }) => action !== "link") } : call)) },
    result: undefined,
  }));
