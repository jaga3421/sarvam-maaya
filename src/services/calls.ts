import type {
  AnswerRequest, CallCard, CallStatus, CallTicket, ConnectedRequest, FinishRequest, FinishSaved, LaterIdeas, Line, RespondRequest, RespondSaved,
  SpeechRequest,
} from "@/contracts/calls";
import type { Script } from "@/contracts/script";
import { answerCall, connectCall, finishCall, hasLink, mayHaveTalked, MINUTES_WITHOUT_COACH, mostMinutes, putOff } from "@/domain/answered";
import { readyLine } from "@/domain/coach-line";
import { DomainError } from "@/domain/errors";
import { buildFacts, raisedMistake } from "@/domain/facts";
import { LIMITS } from "@/domain/limits";
import { hasOwnWords, inOwnWords, shownIn, withNote } from "@/domain/own-words";
import { mistakeTopic } from "@/domain/progress";
import { buildScript } from "@/domain/script/build";
import type { PlainLine } from "@/domain/script/types";
import type { Ctx } from "@/domain/ctx";
import { areTipsReady, readyTips, tipFacts } from "@/domain/tips";
import { addMinutes, sayClock, sayWhen } from "@/domain/time";
import { greetingTurn, voiceWords } from "@/domain/voice-ticket";
import type { Call, Id, Instant, UserDoc } from "@/domain/types";
import type { RateStore } from "@/ports/rate";
import type { Speech } from "@/ports/speech";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";
import { countToday } from "./daily";
import { chooseEngine, type VoiceDeps } from "./voice";
import { callCard, homeView, needProfile, workoutView } from "./views";

export interface LineSigner {
  sign(line: Pick<Line, "lang" | "speech">): string;
  isOurs(line: Pick<Line, "lang" | "speech" | "sig">): boolean;
}

const MAX_SPEECH = 20;
const SPEECH_WINDOW_SECONDS = 600;
/** A call has about 6 lines. Over these, calls go on with the words alone. An address has a limit too. [TUNE] */
export const SPEECH_A_DAY = { person: 100, app: 6_000 };

function cardOf(doc: UserDoc, call: Call, now: Instant): CallCard {
  const card = callCard(doc, call, now);
  if (!card) throw new DomainError("NOT_FOUND");
  return card;
}

export const getCall = (deps: Deps, actor: Actor, callId: Id): Promise<CallStatus> =>
  change(deps, actor, (doc, { now }) => {
    needProfile(doc);
    const call = doc.calls.find((item) => item.id === callId);
    if (!call) throw new DomainError("NOT_FOUND");
    const card = cardOf(doc, call, now);
    return { doc, result: { call: card, workout: workoutView(doc, card.workout.id, now), home: homeView(doc, now) } };
  });

export const respond = (deps: Deps, actor: Actor, { callId, choice }: { callId: Id } & RespondRequest): Promise<RespondSaved> =>
  change(deps, actor, (doc, ctx) => {
    const { timeZone } = needProfile(doc);
    const { doc: next, result: { moved, laterAt } } = putOff(doc, ctx, { callId, choice });
    const when = moved?.when ?? (laterAt && sayWhen(laterAt, ctx.now, timeZone));
    return { doc: next, result: { when, ringsAt: deps.hasTimer && laterAt ? sayClock(laterAt, timeZone) : null, moved, home: homeView(next, ctx.now) } };
  });

/** The short call in full, with every line signed. */
function scriptFor(deps: { lines: LineSigner }, doc: UserDoc, ctx: Ctx, call: Call): Script {
  const [line, tips, shown] = [readyLine(doc, ctx, call), readyTips(doc, ctx, call), shownIn(needProfile(doc).language)];
  const facts = buildFacts(doc, ctx, call, line.own, tips);
  const workout = doc.workouts.find((item) => item.id === call.workoutId);
  const mistake = workout && raisedMistake(doc, workout);
  const script = buildScript(call, facts, mistake ? mistakeTopic(mistake) : "", line.english, tips);
  // Shown in the language of the person, and spoken in English, because she has no other voice yet. Words about pain and
  // the ideas for food and stretches are shown in English.
  const own = (text: string) => (hasOwnWords(shown) && text === line.english && line.own) || (inOwnWords(text, shown) ?? text);
  const signed = ({ lang, display, speech }: PlainLine): Line => ({ lang, display: own(display), speech, sig: deps.lines.sign({ lang, speech }) });
  return { ...script, steps: script.steps.map((step) => ({ ...step, say: (step.id === script.start ? withNote(step.say, shown, step.choices.length > 0) : step.say).map(signed), choices: step.choices.map((choice) => ({ ...choice, label: own(choice.label) })) })) };
}

/** Whether ideas can still come for this call. */
const isWaiting = (doc: UserDoc, ctx: Ctx, call: Call): boolean => tipFacts(doc, ctx, call) !== null && !areTipsReady(doc, ctx, call);
const IDEAS = { looks: 16, everySeconds: 0.7 };
const sleep = (seconds: number) => new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000));

/**
 * The steps with the ideas that were not ready when a call was answered at once. They are written beside the ring, which
 * such a call does not have. No steps when none came in time.
 */
export async function laterIdeas(deps: Deps & { lines: LineSigner }, actor: Actor, { callId }: { callId: Id }, wait = sleep): Promise<LaterIdeas> {
  for (let look = 0; look < IDEAS.looks; look++) {
    if (look > 0) await wait(IDEAS.everySeconds);
    const { steps, isOver } = await change(deps, actor, (doc, ctx) => {
      const call = doc.calls.find((item) => item.id === callId);
      if (!call) throw new DomainError("NOT_FOUND");
      const isOn = call.state === "in_call" && call.engine === "scripted";
      const isReady = isOn && !isWaiting(doc, ctx, call);
      return { doc, result: { steps: isReady ? scriptFor(deps, doc, ctx, call).steps.filter(({ hasIdeas }) => hasIdeas) : [], isOver: !isOn || isReady } };
    });
    if (isOver) return { steps };
  }
  return { steps: [] };
}

/**
 * Answers a ring with a live call if one is possible, else with the script, which always is. So voice can never be a
 * reason for a refusal. The minutes are reserved before the call is saved, and given back when it does not go live.
 */
export async function answer(
  deps: Deps & VoiceDeps & { lines: LineSigner }, actor: Actor, { callId, mic, fallbackFrom }: { callId: Id } & AnswerRequest,
): Promise<CallTicket> {
  const before = await change(deps, actor, (doc, ctx) => {
    needProfile(doc);
    const saved = doc.calls.find((item) => item.id === callId);
    // Refuses here what can no longer be answered, so nothing is reserved for it. This is not saved.
    const { result: call } = answerCall(doc, ctx, { callId, engine: "scripted", fallbackFrom });
    return { doc, result: { kind: call.kind, was: saved?.engine, isLinked: !!saved && hasLink(saved) } };
  });
  // A call gets one link to the voice service. Without a second one, a second answer can only be the script.
  const { version, reason } = before.isLinked && !fallbackFrom ? { version: undefined, reason: "failed" as const }
    : await chooseEngine(deps, actor, { ...before, callId, mic, fallbackFrom });
  const token = version === undefined ? null : deps.tokens.make();
  try {
    // Linked first: a token without its call opens nothing, but a call whose token is unknown could save nothing.
    if (token) await deps.store.linkToken(token.hash, { userId: actor.userId, callId }, LIMITS.callTokenMinutes * 60);
    let isUsed = false;
    const ticket = await change<CallTicket>(deps, actor, (doc, ctx) => {
      // Looked at again, because a link can have been given in the meantime.
      isUsed = doc.calls.some((item) => item.id === callId && mayHaveTalked(item));
      const { doc: next, result: call } = answerCall(doc, ctx, {
        callId, engine: token ? "voice_agent" : "scripted", fallbackFrom, ...(token && { tokenHash: token.hash }),
      });
      // Made while the phone rang. Not ready means the fixed words, so nobody waits for it here.
      const line = readyLine(doc, ctx, call);
      const tips = readyTips(doc, ctx, call);
      const facts = buildFacts(doc, ctx, call, line.own, tips);
      const shared = { callId, kind: call.kind, maxSeconds: mostMinutes(call.kind) * 60 };
      const language = needProfile(doc).language.code;
      const shown = shownIn(needProfile(doc).language);
      if (token && version !== undefined && call.engine === "voice_agent") {
        const agent = {
          slot: call.kind === "post_workout" ? "post" as const : "pre" as const, version, userIdentifier: callId, callToken: token.value, ...voiceWords(facts, language, greetingTurn(doc, ctx.now, call)),
        };
        return { doc: next, result: { ...shared, engine: "voice_agent" as const, agent } };
      }
      const script = scriptFor(deps, doc, ctx, call);
      const ideasLater = isWaiting(doc, ctx, call);
      return { doc: next, result: { ...shared, ...(reason && { fallbackReason: reason }), engine: "scripted" as const, language: shown, script, ...(ideasLater && { ideasLater }) } };
    });
    // Without `fallbackFrom` another window may be talking on that line, so all its minutes stay counted.
    if (ticket.engine === "scripted" && isUsed) await (fallbackFrom ? deps.usage.settle(callId, MINUTES_WITHOUT_COACH) : deps.usage.release(callId));
    else if (ticket.engine === "scripted" && (token || before.was === "voice_agent")) await deps.usage.settle(callId, 0);
    return ticket;
  } catch (error) {
    // Another answer may have won in the meantime. Its live call keeps the minutes.
    const isLive = await change(deps, actor, (doc) => ({
      doc, result: doc.calls.some((call) => call.id === callId && call.state === "in_call" && call.engine === "voice_agent"),
    })).catch(() => true);
    if (token && !isLive) await deps.usage.settle(callId, 0);
    throw error;
  }
}

export const connected = (deps: Deps, actor: Actor, input: { callId: Id } & ConnectedRequest): Promise<void> =>
  change(deps, actor, (doc, ctx) => ({ doc: connectCall(doc, ctx, input), result: undefined }));

/**
 * Ends a call. `mayTellMore` says that somebody has talked in it, so the voice service may still know what was said. The
 * words of the call are not read here, and never saved.
 */
export async function finish(
  deps: Deps & VoiceDeps, actor: Actor, { callId, by, outcome }: { callId: Id } & Omit<FinishRequest, "transcript">,
): Promise<{ saved: FinishSaved; mayTellMore: boolean }> {
  const { isLive, isUnused, isRecent, ...saved } = await change(deps, actor, (doc, ctx) => {
    needProfile(doc);
    const { doc: next, result: call } = finishCall(doc, ctx, { callId, by, outcome });
    return { doc: next, result: {
      call: cardOf(next, call, ctx.now), home: homeView(next, ctx.now),
      isLive: call.engine === "voice_agent" && call.state !== "in_call", isUnused: call.engine === "voice_agent" && !mayHaveTalked(call),
      // The same end can be sent again days later, by the next page.
      isRecent: !!call.endedAt && addMinutes(call.endedAt, LIMITS.callTokenMinutes) > ctx.now,
    } };
  });
  // The minutes stay counted until the voice service says how many they were.
  if (isUnused) await deps.usage.settle(callId, 0);
  else if (isLive) await deps.usage.release(callId);
  return { saved, mayTellMore: isLive && !isUnused && isRecent };
}

/** Speaks one line of a running call. Only lines that our server wrote, or this would be free speech for anyone. */
export async function speech(
  deps: Deps & { lines: LineSigner; speech: Speech; rate: RateStore; countForAddress: () => Promise<unknown> }, actor: Actor, { callId, ...line }: { callId: Id } & SpeechRequest,
): Promise<Uint8Array<ArrayBuffer>> {
  await change(deps, actor, (doc) => {
    const call = doc.calls.find((item) => item.id === callId);
    if (!call) throw new DomainError("NOT_FOUND");
    if (call.state !== "in_call") throw new DomainError("CALL_CLOSED", { from: call.state });
    return { doc, result: undefined };
  });
  if (!deps.lines.isOurs(line)) throw new DomainError("FORBIDDEN");
  if ((await deps.rate.hit("speech", callId, SPEECH_WINDOW_SECONDS)) > MAX_SPEECH) throw new DomainError("RATE_LIMITED");
  // One after the other, so that a person who is over the limit does not use up the lines of everybody.
  await countToday(deps.rate, "speech-person", actor.userId, SPEECH_A_DAY.person);
  await deps.countForAddress();
  await countToday(deps.rate, "speeches", "app", SPEECH_A_DAY.app);
  return deps.speech.speak({ text: line.speech, lang: line.lang });
}
