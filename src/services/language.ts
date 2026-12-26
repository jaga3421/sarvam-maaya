import { z } from "zod";
import { checkLine, keepLine, type LastTime, lineFacts, lineInput, lineRules, type LineStyle, madeFrom } from "@/domain/coach-line";
import { DomainError } from "@/domain/errors";
import { checkReading, READING_RULES, type SecondReading } from "@/domain/second-reading";
import { assertDayHasCome, assertWorkoutTransition } from "@/domain/transitions";
import type { CoachLine, Id } from "@/domain/types";
import type { LanguageModel } from "@/ports/language-model";
import type { RateStore } from "@/ports/rate";
import type { Actor } from "@/ports/store";
import { countToday } from "./daily";
import { change, type Deps } from "./deps";
import { needProfile } from "./views";

/** [TUNE] */
const LINES_A_DAY = { person: 40, app: 2_000 };
const READINGS_A_DAY = { person: 40, app: 1_000 };

export type LanguageDeps = Deps & { model: LanguageModel; rate: RateStore; countForAddress: () => Promise<unknown> };

/** The coach's line is made while the phone rings. */
const LINE_WAIT_MS = 4_000;
/** Runs behind the page that the person already uses. */
const READING_WAIT_MS = 18_000;

const Line = z.object({ line: z.string() });
const amount = z.number().nullish().transform((value) => value ?? null);
const word = z.string().nullish().transform((value) => value ?? null);
const Reading = z.object({
  felt: word, pain_area: word,
  entries: z.array(z.object({ move: z.string(), said: z.string(), sets: z.array(z.object({ reps: amount, seconds: amount, weight_kg: amount })) })),
});

/** One checked sentence about the last workout, or null when the reply does not hold. */
export async function writeLine(model: LanguageModel, facts: LastTime, style: LineStyle): Promise<string | null> {
  const { line } = await model.ask({ job: "coach-line", rules: lineRules(style), input: lineInput(facts), reply: Line, effort: "fast", waitMs: LINE_WAIT_MS });
  return checkLine(line, facts, style);
}

/** In the language of the person for the live coach, and in English for the script, which speaks English to everybody. */
export async function writeLines(model: LanguageModel, facts: LastTime, style: LineStyle): Promise<CoachLine | null> {
  // One of them can fail alone.
  const write = (one: LineStyle) => writeLine(model, facts, one).catch(() => null);
  const [own, english] = await Promise.all([write(style), style === "en" ? null : write("en")]);
  const line = { madeFrom: madeFrom(facts, style), own: own ?? "", english: (style === "en" ? own : english) ?? "" };
  return line.own || line.english ? line : null;
}

/** The careful second reading of a note. The model thinks here, which takes 3 to 18 seconds. */
export async function readAgain(model: LanguageModel, note: string, today: readonly string[]): Promise<SecondReading> {
  const raw = await model.ask({ job: "note", rules: READING_RULES, input: note, reply: Reading, effort: "careful", waitMs: READING_WAIT_MS });
  return checkReading(raw, note, today);
}

/**
 * Has the coach's line ready before the call is answered. Runs beside the ring, never before it and never inside an
 * answer, so no call waits for it. Without a line the coach says the fixed words.
 */
export async function prepareLine(deps: LanguageDeps, userId: Id, callId: Id): Promise<{ ready: boolean }> {
  const actor: Actor = { kind: "system", userId, reason: "ring" };
  const wanted = await change(deps, actor, (doc, ctx) => {
    const call = doc.calls.find((item) => item.id === callId);
    return { doc, result: call ? { made: lineFacts(doc, ctx, call), old: call.coachLine } : null };
  });
  if (!wanted?.made) return { ready: false };
  const { facts, style, key } = wanted.made;
  if (wanted.old?.madeFrom === key) return { ready: true };
  try {
    // Each throws over its limit. The person comes first, so that one of them cannot use up a shared address.
    await countToday(deps.rate, "coach-line", userId, LINES_A_DAY.person);
    await deps.countForAddress();
    await countToday(deps.rate, "coach-lines", "app", LINES_A_DAY.app);
  } catch {
    // The coach says the fixed words.
    return { ready: false };
  }
  const line = await writeLines(deps.model, facts, style);
  return { ready: line !== null && await change(deps, actor, (doc, ctx) => keepLine(doc, ctx, callId, line)) };
}

/** Reads the words of a note once more, for the log on the screen. Saves nothing, and keeps neither the words nor the reply. */
export async function rereadNote(
  deps: LanguageDeps, actor: Actor & { kind: "user" }, { workoutId, note }: { workoutId: Id; note: string },
): Promise<SecondReading> {
  const today = await change(deps, actor, (doc, { now }) => {
    needProfile(doc);
    const workout = doc.workouts.find((item) => item.id === workoutId);
    if (!workout) throw new DomainError("NOT_FOUND");
    assertWorkoutTransition(workout.state, "done");
    assertDayHasCome(doc, workout, now);
    return { doc, result: workout.items.map(({ exerciseId }) => exerciseId) };
  });
  await countToday(deps.rate, "reading", actor.userId, READINGS_A_DAY.person);
  await deps.countForAddress();
  await countToday(deps.rate, "readings", "app", READINGS_A_DAY.app);
  return readAgain(deps.model, note, today);
}
