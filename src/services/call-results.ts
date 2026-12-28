import { z } from "zod";
import { minutesOf, MINUTES_WITHOUT_COACH, mostMinutes } from "@/domain/answered";
import { callInput, callRules, type SaidLine } from "@/domain/call-words";
import { DomainError } from "@/domain/errors";
import { addMinutes } from "@/domain/time";
import type { Call, CallKind, Id } from "@/domain/types";
import { type EndedInput, endedByVoice, hasEnded, hasTold } from "@/domain/voice-tools";
import type { LanguageModel } from "@/ports/language-model";
import type { RateStore } from "@/ports/rate";
import type { Actor } from "@/ports/store";
import type { PastCall, VoiceResult } from "@/ports/voice";
import { countToday } from "./daily";
import { change, type Deps } from "./deps";
import type { VoiceDeps } from "./voice";

export type ResultDeps = Deps & Pick<VoiceDeps, "usage"> & {
  rate: RateStore; model: LanguageModel;
  /** Asks the voice service about a call of this kind. Null when it cannot be asked. */
  results: (kind: CallKind) => ((call: PastCall) => Promise<VoiceResult | null>) | null;
};

/** The service answers from a copy for 60 seconds, so asking earlier would only make the next answer old. */
const WAITS_SECONDS = [75, 60];
const MARGIN_MINUTES = 10;
/** Each call is read once, so its live minutes limit a person. This is for everybody together. [TUNE] */
const READS_A_DAY = 1_000;
const READ_WAIT_MS = 15_000;

const Heard = z.object({
  felt: z.enum(["easy", "right", "hard"]).nullable(), pain_area: z.string().nullable(), urgent: z.boolean().nullable(), note: z.string().nullable(),
});

const sleep = (seconds: number) => new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000));

/**
 * After a live call: finds what is still missing, such as how the workout felt. First it waits for the agent's own notes,
 * then it asks for them, and only then a language model reads the words that the page has sent. The words live in this
 * function alone. A new time and pain do not wait for this: the agent saves them during the call.
 */
export async function collectResults(
  deps: ResultDeps, { userId, callId, words = [] }: { userId: Id; callId: Id; words?: readonly SaidLine[] }, wait = sleep,
): Promise<{ from: "hook" | "pulled" | "words" | "nothing" }> {
  const actor: Actor = { kind: "system", userId, reason: "voice_hook" };
  const look = () => change(deps, actor, (doc) => {
    const call = find(doc.calls, callId);
    return { doc, result: { call, isTold: hasTold(doc, call), hasNotes: hasEnded(call) } };
  });
  const save = (told: EndedInput, source: "pulled" | "client_transcript") => change(deps, actor, (doc, ctx) =>
    ({ doc: endedByVoice(doc, ctx, find(doc.calls, callId), told, source), result: undefined }), { mustSave: true });

  let now = await look();
  const { kind, answeredAt, connectedAt, endedAt } = now.call;
  const ask = deps.results(kind);
  if (ask && answeredAt && endedAt) {
    const call = { callId, from: addMinutes(answeredAt, -MARGIN_MINUTES), to: addMinutes(endedAt, MARGIN_MINUTES) };
    let isUnknown = false;
    for (const seconds of WAITS_SECONDS) {
      await wait(seconds);
      now = await look();
      if (now.isTold) return { from: "hook" };
      // The notes have come, so asking for them would give the same.
      isUnknown = false;
      if (now.hasNotes) break;
      const found = await ask(call).catch(() => undefined);
      isUnknown = found === null;
      if (!found) continue;
      await save({ ...found.told, interaction_id: found.interactionId }, "pulled");
      const minutes = minutesOf(found.seconds, mostMinutes(kind));
      if (minutes !== null) await deps.usage.settle(callId, minutes);
      now = await look();
      if (now.isTold) return { from: "pulled" };
      break;
    }
    // Hung up while it was still connecting: neither the page nor the voice service knows of a talk.
    if (isUnknown && !connectedAt) await deps.usage.settle(callId, MINUTES_WITHOUT_COACH);
  }
  if (now.isTold) return { from: "hook" };

  const input = callInput(words);
  if (input === null) return { from: "nothing" };
  try {
    // The page can send the same end twice.
    await countToday(deps.rate, "call-words", callId, 1);
    await countToday(deps.rate, "calls-words", "app", READS_A_DAY);
    const heard = await deps.model.ask({ job: "call-words", rules: callRules(kind), input, reply: Heard, effort: "fast", waitMs: READ_WAIT_MS });
    const { felt, pain_area, urgent, note } = heard;
    await save({ felt, pain_area, urgent, ...(kind === "post_workout" ? { question: note } : { feeling: note }) }, "client_transcript");
    return { from: "words" };
  } catch (error) {
    // Over a limit, or no readable answer. The adapter has logged the reason, without the words.
    if (error instanceof DomainError && ["RATE_LIMITED", "UPSTREAM"].includes(error.code)) return { from: "nothing" };
    throw error;
  }
}

function find(calls: readonly Call[], callId: Id): Call {
  const call = calls.find((item) => item.id === callId);
  if (!call) throw new DomainError("NOT_FOUND");
  return call;
}
