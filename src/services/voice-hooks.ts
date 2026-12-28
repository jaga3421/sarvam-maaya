import { minutesOf, mostMinutes } from "@/domain/answered";
import type { Ctx } from "@/domain/ctx";
import { DomainError } from "@/domain/errors";
import { LIMITS } from "@/domain/limits";
import type { Call, UserDoc } from "@/domain/types";
import {
  callOfToken, endedByVoice, painByVoice, readPain, readUpdate, sayRefused, type ToolReply, updateByVoice,
} from "@/domain/voice-tools";
import { change, type Deps } from "./deps";
import { LIVE_TALK, onLiveTalk } from "./talk-live";
import type { VoiceDeps } from "./voice";

/** What the voice agent sent. Only the names below are ever read, so a user ID in it means nothing. */
export type HookBody = Record<string, unknown>;

const MAX_TOKEN = 100;
const isLiveTalk = ({ call_token: token }: HookBody): boolean => typeof token === "string" && token.startsWith(LIVE_TALK);

/** Finds the person through the token alone, then runs the rule on that one call. Any of them can bring news of a pain. */
export async function onCall<T>(
  deps: Deps & VoiceDeps, body: HookBody, rule: (doc: UserDoc, ctx: Ctx, call: Call) => { doc: UserDoc; result: T }, orClosed = false,
): Promise<T> {
  const token = body.call_token;
  if (typeof token !== "string" || !token || token.length > MAX_TOKEN) throw new DomainError("NOT_FOUND");
  const hash = deps.tokens.hash(token);
  const found = await deps.store.findByToken(hash);
  if (!found) throw new DomainError("NOT_FOUND");
  if (isLiveTalk(body)) return onLiveTalk(deps, found, rule);
  return change(deps, { kind: "system", userId: found.userId, reason: "voice_hook" }, (doc, ctx) =>
    rule(doc, ctx, callOfToken(doc, ctx, { callId: found.callId, hash, orClosed })), { mustSave: true });
}

/** A refusal is a normal reply, because the agent has to say it. */
export async function updateWorkout(deps: Deps & VoiceDeps, body: HookBody): Promise<ToolReply> {
  const read = readUpdate(body);
  if ("ask" in read) {
    return onCall(deps, body, (doc) => ({ doc, result: { ok: false, say: read.ask, start: "" } }));
  }
  try {
    return await onCall(deps, body, (doc, ctx, call) => updateByVoice(doc, ctx, call, read.decision));
  } catch (error) {
    const reply = sayRefused(error, read.decision);
    if (reply) return reply;
    throw error;
  }
}

/** Also shortly after the call: someone can say it and hang up before the agent has sent it. */
export const reportPain = (deps: Deps & VoiceDeps, body: HookBody): Promise<{ ok: boolean; say: string }> =>
  onCall(deps, body, (doc, ctx, call) => painByVoice(doc, ctx, call, readPain(body)), true);

/** Often arrives after the page has closed the call. It also says how long the call was, and only this may lower the count. */
export async function callEnded(deps: Deps & VoiceDeps, body: HookBody): Promise<void> {
  // Named one by one: only the words of a call may say "urgent" here.
  const { interaction_id, pain_area, decision, feeling, felt, question } = body;
  const told = { interaction_id, pain_area, decision, feeling, felt, question };
  const { id: callId, kind } = await onCall(deps, body, (doc, ctx, call) => ({ doc: endedByVoice(doc, ctx, call, told), result: call }), true);
  const minutes = minutesOf(body.seconds, isLiveTalk(body) ? LIMITS.minutesAnyCall : mostMinutes(kind));
  // Only the first settling counts, so a repeat is harmless.
  if (minutes !== null) await deps.usage.settle(callId, minutes);
}
