import type { VoiceTicket } from "@/contracts/calls";
import { currentWorkout, isResting } from "@/domain/calls";
import type { Ctx } from "@/domain/ctx";
import { DomainError } from "@/domain/errors";
import { buildFacts, type FirstCallFacts } from "@/domain/facts";
import { LIMITS } from "@/domain/limits";
import { localDate } from "@/domain/time";
import type { Call, CallEvent, Id, UserDoc, Workout } from "@/domain/types";
import { anyTimeWords } from "@/domain/voice-ticket";
import type { RateStore } from "@/ports/rate";
import type { Actor } from "@/ports/store";
import { countToday, inToday } from "./daily";
import { change, type Deps } from "./deps";
import { needProfile } from "./views";
import { roomFor, type VoiceDeps } from "./voice";

// A live talk at any time. It is no call of a workout, so it never gets a row in the document. What its tools need is
// kept in short notes: the workout that it is about, and what the tools have done.

/** The token of such a talk begins with this. */
export const LIVE_TALK = "a.";

const LINK_SECONDS = 60;
const KEEP_SECONDS = LIMITS.callTokenMinutes * 60;
const A_DAY = "live-talk";
const linkNote = (userId: Id): string => `any-link:${userId}`;
const talkNote = (callId: Id): string => `any-talk:${callId}`;

interface Note { workoutId: Id; events: CallEvent[] }
type LiveTalkDeps = Deps & VoiceDeps & { rate: RateStore };

/** Today's open workout, else the next one, else the last. */
function workoutFor(doc: UserDoc, { now }: Ctx): Workout {
  const today = localDate(now, needProfile(doc).timeZone);
  const all = [...doc.workouts].sort((a, b) => a.startAt.localeCompare(b.startAt));
  const open = all.filter(({ state }) => state === "planned" || state === "confirmed" || state === "in_progress");
  const workout = open.find(({ date }) => date === today) ?? open.find(({ date }) => date > today) ?? all.at(-1);
  if (!workout) throw new DomainError("NOT_FOUND");
  return workout;
}

const callOf = (id: Id, { workoutId, events }: Note): Call =>
  ({ id, workoutId, kind: "pre_workout", dueAt: "", state: "in_call", attempt: 1, origin: "manual", events });

/** Begins a talk: its minutes are reserved, and its one link can be fetched for a minute. */
export async function startLiveTalk(deps: LiveTalkDeps & { agent: { version: number } | null }, actor: Actor): Promise<VoiceTicket> {
  const { agent, notes } = deps;
  const { userId } = actor;
  if (!agent) throw new DomainError("NOT_FOUND");
  const callId = deps.ids();
  const { workoutId, words } = await change(deps, actor, (doc, ctx) => {
    const { language } = needProfile(doc);
    // An agent speaks freely, so nobody can promise that it offers no training. The chat says until when, in fixed words.
    if (isResting(doc, ctx.now)) throw new DomainError("RESTING");
    if (!doc.consents.calls?.granted) throw new DomainError("CONSENT_NEEDED");
    if (doc.calls.some(({ state }) => state === "ringing" || state === "in_call")) throw new DomainError("CALL_BUSY");
    const workout = workoutFor(doc, ctx);
    const facts = buildFacts(doc, ctx, callOf(callId, { workoutId: workout.id, events: [] })) as FirstCallFacts;
    return { doc, result: { workoutId: workout.id, words: anyTimeWords(facts, language.code) } };
  });

  const counted = await countToday(deps.rate, A_DAY, userId, LIMITS.anyCallsADay);
  let isReserved = false;
  try {
    const minutes = LIMITS.minutesAnyCall;
    // The person hears one reason for every full limit: there is no room now, and the chat goes on.
    if ((await deps.usage.reserve({ ...roomFor(deps, actor, minutes), callId })) !== "ok") throw new DomainError("CALL_BUSY");
    isReserved = true;
    const { value } = deps.tokens.make();
    const callToken = `${LIVE_TALK}${value}`;
    await notes.write(talkNote(callId), JSON.stringify({ workoutId, events: [] } satisfies Note), KEEP_SECONDS);
    await deps.store.linkToken(deps.tokens.hash(callToken), { userId, callId }, KEEP_SECONDS);
    await notes.write(linkNote(userId), callId, LINK_SECONDS);
    return {
      callId, kind: "pre_workout", maxSeconds: minutes * 60, engine: "voice_agent",
      agent: { slot: "any", version: agent.version, userIdentifier: callId, callToken, ...words },
    };
  } catch (error) {
    await counted.undo();
    if (isReserved) await deps.usage.settle(callId, 0);
    throw error;
  }
}

/** Uses up the one link of the talk that this person has just begun. Counted, so that of two requests only one gets it. */
export async function claimLiveTalk({ notes, rate }: LiveTalkDeps, { userId }: Actor): Promise<Id> {
  const [callId] = await notes.read([linkNote(userId)]);
  if (!callId) throw new DomainError("NOT_FOUND");
  if ((await rate.hit("live-talk-link", callId, 2 * LINK_SECONDS)) > 1) throw new DomainError("CALL_CLOSED");
  return callId;
}

/** No link came of it, so nothing was used. The next try is a new talk. */
export async function dropLiveTalk({ usage, rate }: LiveTalkDeps, { userId }: Actor, callId: Id): Promise<void> {
  await usage.settle(callId, 0);
  await rate.undo(A_DAY, inToday(userId));
}

const readNote = async ({ notes }: VoiceDeps, callId: Id): Promise<Note | null> => {
  const [text] = await notes.read([talkNote(callId)]);
  return text ? JSON.parse(text) as Note : null;
};

/**
 * Runs the rule of a tool for a talk. The rules write into the call, so there is one for as long as they run. In the
 * document it names no workout: otherwise a new time would find a first call already going on, and plan none.
 */
export async function onLiveTalk<T>(
  deps: Deps & VoiceDeps, { userId, callId }: { userId: Id; callId: Id }, rule: (doc: UserDoc, ctx: Ctx, call: Call) => { doc: UserDoc; result: T },
): Promise<T> {
  // A report of pain must also get through without the note.
  const note = await readNote(deps, callId).catch(() => null);
  let kept: Note | null = null;
  const result = await change(deps, { kind: "system", userId, reason: "voice_hook" }, (doc, ctx) => {
    const isKnown = note && currentWorkout(doc, note.workoutId);
    const about: Note = isKnown ? note : { workoutId: workoutFor(doc, ctx).id, events: [] };
    const call = callOf(callId, about);
    const during = { ...doc, calls: [...doc.calls, { ...call, workoutId: "" }] };
    const { doc: next, result: answer } = rule(during, ctx, call);
    if (next === during) return { doc, result: answer };
    kept = { ...about, events: next.calls.find(({ id }) => id === callId)?.events ?? about.events };
    const { calls, ...rest } = next;
    const others = calls.filter(({ id }) => id !== callId);
    return { doc: { ...rest, calls: others }, result: answer };
  }, { mustSave: true });
  // It is saved already, so a lost note must not tell the coach that it is not.
  if (kept) await deps.notes.write(talkNote(callId), JSON.stringify(kept), KEEP_SECONDS).catch(() => {});
  return result;
}
