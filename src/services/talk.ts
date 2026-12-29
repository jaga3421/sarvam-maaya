import { z } from "zod";
import type { Line, SpeechRequest } from "@/contracts/calls";
import type { TalkHeard, TalkReply, TalkRequest } from "@/contracts/talk";
import { DomainError } from "@/domain/errors";
import { isResting } from "@/domain/calls";
import { painIn } from "@/domain/pain-denied";
import { painWords } from "@/domain/pain-words";
import { isPlainQuestion } from "@/domain/plain-question";
import { HURT_QUESTION, TALK_WORDS } from "@/domain/talk";
import { inOwnWords, isIn } from "@/domain/own-words";
import { isYes } from "@/domain/talk-heard";
import { localDate } from "@/domain/time";
import { aboutWorkout, askPain, canLog, checkAlone, checkRest, checkTalk, keepRest, type RawTalk, setsOf, SLOW, speakIn, TALK_RULES, talkFacts, talkInput, type TalkTurn, yesToPain } from "@/domain/talk-turn";
import { noteLanguage, type NoteType, OUTPUT_RULES, readNote, vocabularyOf } from "@/domain/voice-note";
import type { Dictate } from "@/ports/dictate";
import type { LanguageModel } from "@/ports/language-model";
import type { PainSense } from "@/ports/pain-sense";
import type { RateStore } from "@/ports/rate";
import type { Speech } from "@/ports/speech";
import type { LanguageCode } from "@/domain/types";
import type { Actor } from "@/ports/store";
import { type LineSigner, SPEECH_A_DAY } from "./calls";
import { countToday } from "./daily";
import { change, type Deps } from "./deps";
import { soundsLikePain } from "./pain-sense";
import { needProfile } from "./views";

/** [TUNE] */
const TURNS_A_DAY = { person: 80, app: 3_000 };
const RECORDINGS_A_DAY = { person: 80, app: 2_000 };
const MAX_SPEECH = 20;
const SPEECH_WINDOW_SECONDS = 600;
const TALK_WAIT_MS = 8_000;
/** So that she does not always answer with the same words. [TUNE] */
const TALK_FREEDOM = 0.3;

type User = Actor & { kind: "user" };
type Limited = Deps & { rate: RateStore; countForAddress: () => Promise<unknown> };
export type HearDeps = Limited & { dictate: Dictate };
export type TalkDeps = Limited & { model: LanguageModel; painSense: PainSense; lines: LineSigner; /** The languages that can be spoken. */ voices: readonly string[] };
export type TalkSpeechDeps = Limited & { lines: LineSigner; speech: Speech };

/** The model fills this in from the first to the last. `understood` helps it to get the rest right, and nobody reads it. */
const Told = z.object({
  understood: z.string(), action: z.enum(["none", "log", "move", "skip", "call_before", "call_after", "pain"]),
  day: z.enum(["today", "tomorrow"]).nullable(), time: z.string().nullable(), felt: z.enum(["easy", "right", "hard"]).nullable(),
  entries: z.array(z.object({ move: z.string(), said: z.string(), unit: z.enum(["reps", "seconds"]), numbers: z.array(z.number()), weights_kg: z.array(z.number()) })),
  say: z.string(),
});

/** One after the other, so that a person who is over the limit does not use up what everybody shares. */
async function count({ rate, countForAddress }: Limited, { userId }: User, name: [person: string, app: string], most: { person: number; app: number }): Promise<void> {
  await countToday(rate, name[0], userId, most.person);
  await countForAddress();
  await countToday(rate, name[1], "app", most.app);
}

const PART = 200;
/** As many words as a request may have. A pain after them takes the place of the last ones. */
function shorten(words: string): string {
  const [start, pain] = [words.slice(0, TALK_WORDS).trim(), painWords(words)];
  if (!pain || painWords(start)?.urgent === pain.urgent) return start;
  for (let at = TALK_WORDS - PART; at < words.length; at += PART / 4) {
    // From a new word on, because half a word can look like another one.
    const part = `${words} `.slice(at, at + PART).replace(/^\S*\s+|\S*$/g, "").trim();
    if (painWords(part)?.urgent === pain.urgent) return `${words.slice(0, TALK_WORDS - PART - 2).trim()} ; ${part}`.slice(0, TALK_WORDS);
  }
  return start;
}

/** The words of a recording, with a draft of the log when a workout can be logged. Saves nothing. */
export async function hearTalk(deps: HearDeps, actor: User, { workoutId, audio, type }: { workoutId: string | null; audio: Uint8Array<ArrayBuffer>; type: NoteType }): Promise<TalkHeard> {
  const { workout, language } = await change(deps, actor, (doc, { now }) => {
    const profile = needProfile(doc);
    const about = aboutWorkout(doc, now, workoutId);
    // While somebody rests, no card may come from a recording either, unless it is about an earlier day.
    const mayLog = !isResting(doc, now) || (about !== undefined && about.date < localDate(now, profile.timeZone));
    return { doc, result: { workout: about && mayLog && canLog(doc, about, now) ? about : null, language: noteLanguage(profile.language) } };
  });
  if (audio.length === 0) throw new DomainError("UNSUPPORTED_MEDIA");
  await count(deps, actor, ["talk-hear", "talk-hears"], RECORDINGS_A_DAY);
  const items = workout?.items ?? [];
  const heard = await deps.dictate.listen({ audio, type, language, vocabulary: vocabularyOf(items), rules: OUTPUT_RULES });
  const texts = [heard.text, heard.transcript].map((one) => one.trim());
  // A pain that only one of the two texts names must not get lost.
  const words = texts.find((one) => painWords(one)?.urgent) ?? texts.find((one) => painWords(one)) ?? (texts[0] || texts[1]!);
  const draft = workout && readNote(heard, items);
  return { words: shorten(words), draft: draft?.entries.length ? draft : null, workoutId: workout?.id ?? null };
}

/** One turn of the chat. It changes nothing: what she offers is a card, and the person decides. */
export async function talk(deps: TalkDeps, actor: User, request: TalkRequest): Promise<TalkReply> {
  const { words, painAsked } = request;
  // Before every limit, and before we look for the workout: this costs nothing, and nobody who is hurt may hear "too
  // many tries" or "not found". After a no the same words are not asked about again, and `checkTalk` keeps the model silent about them.
  if (!painAsked && painIn(words) !== "none") return { ...askPain(words), line: lineOf(deps, HURT_QUESTION, "en-IN") };

  const yes = painAsked ? null : yesToPain(request);
  if (yes === "pain") return { ...askPain(words), line: lineOf(deps, HURT_QUESTION, "en-IN") };

  const { doc, now, asked, lang } = await change(deps, actor, (current, ctx) => {
    const { style, code, lang: own } = speakIn(needProfile(current), words);
    const about = aboutWorkout(current, ctx.now, request.workoutId ?? request.log?.workoutId ?? null);
    return { doc: current, result: { doc: current, now: ctx.now, lang: own, asked: { ...request, about, code, facts: talkFacts(current, ctx.now, about, style) } } };
  });
  const reply = (made: TalkTurn): TalkReply => {
    const { isOwn, ...turn } = keepRest(made, doc, now, asked);
    const own = isOwn ? null : inOwnWords(turn.say, asked.code);
    return { ...turn, ...(own && { say: own }), line: lineOf(deps, own ?? turn.say, isOwn || own ? lang : "en-IN") };
  };

  await count(deps, actor, ["talk", "talks"], TURNS_A_DAY);

  const alone = checkRest(doc, now, asked) ?? checkAlone(doc, now, asked);
  const [hurts, raw] = await Promise.all([
    // "Nothing hurts" has a word for pain, and is no question. The turn is counted for this address already.
    // A bare yes sounds like anything, so it counts only after a question about how they are.
    painAsked || painWords(words) || (isYes(words) && !yes) ? false : soundsLikePain({ ...deps, countForAddress: async () => undefined }, actor, words, isPlainQuestion(words)).then(({ ask }) => ask),
    // The adapter has logged the reason, without the words.
    alone ? null : askTwice(deps.model, talkInput(asked.facts, request), asked.code).then((told): RawTalk => ({ ...told, entries: told.entries.map(setsOf) })).catch(() => null),
  ]);
  if (hurts) return reply(askPain(words));
  if (alone) return reply(alone);
  if (!raw) return { ...reply({ say: SLOW, askPain: null, propose: null }), isDown: true };
  return reply(checkTalk(raw, doc, now, asked));
}

/** Now and then the model fills in nothing at all, or answers in English instead of the language of the person, and does better at once when it is asked again. */
async function askTwice(model: LanguageModel, input: string, code: LanguageCode): Promise<z.infer<typeof Told>> {
  const ask = (waitMs: number) => model.ask({ job: "talk", rules: TALK_RULES, input, reply: Told, effort: "fast", freedom: TALK_FREEDOM, waitMs });
  const told = await ask(TALK_WAIT_MS);
  const isBlank = told.action === "none" && !told.say.trim() && told.entries.length === 0;
  if (isBlank) return ask(TALK_WAIT_MS / 2);
  if (isIn(told.say, code)) return told;
  // An answer in the wrong language is still better than none.
  return ask(TALK_WAIT_MS / 2).then((again) => (isIn(again.say, code) ? again : told), () => told);
}

function lineOf({ lines, voices }: TalkDeps, speech: string, lang: string): Line | null {
  return voices.includes(lang) ? { display: speech, speech, lang, sig: lines.sign({ lang, speech }) } : null;
}

/** Speaks a line of the chat. Only lines that our server wrote, or this would be free speech for anyone. */
export async function speakTalk(deps: TalkSpeechDeps, actor: User, line: SpeechRequest): Promise<Uint8Array<ArrayBuffer>> {
  await change(deps, actor, (doc) => ({ doc, result: needProfile(doc).displayName }));
  if (!deps.lines.isOurs(line)) throw new DomainError("FORBIDDEN");
  if ((await deps.rate.hit("talk-speech", actor.userId, SPEECH_WINDOW_SECONDS)) > MAX_SPEECH) throw new DomainError("RATE_LIMITED");
  // A long chat must not take the voice from a call later that day. Only the total of the app is one for both.
  await count(deps, actor, ["talk-speech-person", "speeches"], SPEECH_A_DAY);
  return deps.speech.speak({ text: line.speech, lang: line.lang });
}
