import { DomainError } from "@/domain/errors";
import type { CallKind } from "@/domain/types";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";

export type VoiceSlot = "pre" | "post";

const KIND: Record<VoiceSlot, CallKind> = { pre: "pre_workout", post: "post_workout" };
const LINK_SECONDS = 60;

/** Uses up the one link of the call this person has just answered. Throws NOT_FOUND, or CALL_CLOSED the second time. */
export function claimVoiceLink(deps: Deps, actor: Actor, slot: VoiceSlot): Promise<void> {
  return change(deps, actor, (doc, { now }) => {
    const earliest = Date.parse(now) - LINK_SECONDS * 1000;
    const call = doc.calls.find((item) => item.state === "in_call" && item.engine === "voice_agent" && !item.connectedAt
      && item.kind === KIND[slot] && Date.parse(item.answeredAt ?? "") >= earliest);
    // Answering again gives the call a new token, and with it a new link.
    const key = call?.tokenHash;
    if (!call || !key) throw new DomainError("NOT_FOUND");
    if (call.events.some((event) => event.action === "link" && event.key === key)) throw new DomainError("CALL_CLOSED");
    const used = { ...call, events: [...call.events, { at: now, action: "link" as const, key, response: {} }] };
    return { doc: { ...doc, calls: doc.calls.map((item) => (item.id === call.id ? used : item)) }, result: undefined };
  });
}
