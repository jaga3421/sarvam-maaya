import type {
  AnswerRequest, CallCard, CallStatus, CallTicket, ConnectedRequest, FinishRequest, FinishSaved, Line, RespondRequest, RespondSaved,
  SpeechRequest,
} from "@/contracts/calls";
import type { Script } from "@/contracts/script";
import { answerCall, connectCall, finishCall, putOff } from "@/domain/answered";
import { DomainError } from "@/domain/errors";
import { buildFacts, raisedMistake } from "@/domain/facts";
import { LIMITS } from "@/domain/limits";
import { mistakeTopic } from "@/domain/progress";
import { buildScript } from "@/domain/script/build";
import type { PlainLine } from "@/domain/script/types";
import { sayWhen } from "@/domain/time";
import type { Call, Id, Instant, UserDoc } from "@/domain/types";
import type { RateStore } from "@/ports/rate";
import type { Speech } from "@/ports/speech";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";
import { callCard, homeView, needProfile, workoutView } from "./views";

export interface LineSigner {
  sign(line: Pick<Line, "lang" | "speech">): string;
  isOurs(line: Pick<Line, "lang" | "speech" | "sig">): boolean;
}

const MAX_SPEECH = 20;
const SPEECH_WINDOW_SECONDS = 600;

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
    return { doc: next, result: { when, moved, home: homeView(next, ctx.now) } };
  });

/** Every call runs by taps until the live coach is added here. That needs no microphone and no minutes, so it always works. */
export const answer = (
  deps: Deps & { lines: LineSigner }, actor: Actor, { callId, fallbackFrom }: { callId: Id } & AnswerRequest,
): Promise<CallTicket> =>
  change(deps, actor, (doc, ctx) => {
    const { doc: next, result: call } = answerCall(doc, ctx, { callId, engine: "scripted", fallbackFrom });
    const workout = doc.workouts.find((item) => item.id === call.workoutId);
    const mistake = workout && raisedMistake(doc, workout);
    const script = buildScript(call, buildFacts(doc, ctx, call), mistake ? mistakeTopic(mistake) : "");
    const signed = ({ lang, display, speech }: PlainLine): Line => ({ lang, display, speech, sig: deps.lines.sign({ lang, speech }) });
    const ready: Script = { ...script, steps: script.steps.map((step) => ({ ...step, say: step.say.map(signed) })) };
    const minutes = call.kind === "post_workout" ? LIMITS.minutesPostCall : LIMITS.minutesPreCall;
    return { doc: next, result: { callId, kind: call.kind, maxSeconds: minutes * 60, engine: "scripted", script: ready } };
  });

export const connected = (deps: Deps, actor: Actor, input: { callId: Id } & ConnectedRequest): Promise<void> =>
  change(deps, actor, (doc, ctx) => ({ doc: connectCall(doc, ctx, input), result: undefined }));

/** The transcript is not read or kept yet. */
export const finish = (deps: Deps, actor: Actor, { callId, by, outcome }: { callId: Id } & FinishRequest): Promise<FinishSaved> =>
  change(deps, actor, (doc, ctx) => {
    needProfile(doc);
    const { doc: next, result: call } = finishCall(doc, ctx, { callId, by, outcome });
    return { doc: next, result: { call: cardOf(next, call, ctx.now), home: homeView(next, ctx.now) } };
  });

/** Speaks one line of a running call. Only lines that our server wrote, or this would be free speech for anyone. */
export async function speech(
  deps: Deps & { lines: LineSigner; speech: Speech; rate: RateStore }, actor: Actor, { callId, ...line }: { callId: Id } & SpeechRequest,
): Promise<Uint8Array<ArrayBuffer>> {
  await change(deps, actor, (doc) => {
    const call = doc.calls.find((item) => item.id === callId);
    if (!call) throw new DomainError("NOT_FOUND");
    if (call.state !== "in_call") throw new DomainError("CALL_CLOSED", { from: call.state });
    return { doc, result: undefined };
  });
  if (!deps.lines.isOurs(line)) throw new DomainError("FORBIDDEN");
  if ((await deps.rate.hit("speech", callId, SPEECH_WINDOW_SECONDS)) > MAX_SPEECH) throw new DomainError("RATE_LIMITED");
  return deps.speech.speak({ text: line.speech, lang: line.lang });
}
