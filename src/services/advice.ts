import { z } from "zod";
import { ADVICE_RULES, adviceInput, ASK_ABOUT_PAIN, checkAdvice, checkHeard, painTold, readTold, type Told } from "@/domain/advice";
import { dayName, isDemo, shortAnswer } from "@/domain/demo";
import { DomainError } from "@/domain/errors";
import { nextAfter } from "@/domain/facts";
import { isEvening } from "@/domain/time";
import type { Workout } from "@/domain/types";
import { painByVoice, readPain, saidBefore, type SaidReply, saveByVoice, shortWorkout } from "@/domain/voice-tools";
import type { LanguageModel } from "@/ports/language-model";
import type { RateStore } from "@/ports/rate";
import { countToday } from "./daily";
import type { Deps } from "./deps";
import type { VoiceDeps } from "./voice";
import { type HookBody, onCall } from "./voice-hooks";

/** Together with two saves the answer is there within 3 seconds. [TUNE] */
const ADVICE_WAIT_MS = 2_300;
/** [TUNE] */
const ADVICE_A_DAY = { person: 80, app: 500 };

const Reply = z.object({
  felt: z.enum(["easy", "right", "hard"]).nullable(), pain_area: z.string().nullable(),
  entries: z.array(z.object({ move: z.string(), said: z.string(), amounts: z.array(z.number()) })), advice: z.string(),
});

export type AdviceDeps = Deps & VoiceDeps & { model: LanguageModel; rate: RateStore };

/** What the person calls the day, and whether the evening is still to come. */
interface Moment { day?: string; isEarly?: boolean }

/** Asks once. `rest` is null when the sentence does not pass our check. */
export async function askForAdvice(model: LanguageModel, told: Told, workout: Pick<Workout, "items">, { day, isEarly }: Moment = {}) {
  const raw = await model.ask({ job: "advice", rules: ADVICE_RULES, input: adviceInput(told, workout, day, isEarly), reply: Reply, effort: "fast", waitMs: ADVICE_WAIT_MS });
  return { ...checkHeard(raw, told, workout), rest: checkAdvice(raw.advice), raw };
}

/**
 * The tool for a workout that has no numbers yet: saves what the person did and says how to rest and what comes next. The plan is always ours.
 * The words are used here and nowhere else. Slow or wrong, and the coach says our own sentence.
 */
export async function saveAndAdvise(deps: AdviceDeps, body: HookBody): Promise<SaidReply> {
  const told = readTold(body);
  const key = deps.tokens.hash(JSON.stringify([body.call_token, told])).slice(0, 32);
  const pain = painTold(told);
  if (pain === "urgent") {
    return onCall(deps, body, (doc, ctx, call) => painByVoice(doc, ctx, call, readPain({ area: `${told.sets} ${told.feeling}`.trim(), urgent: "yes" })));
  }
  const found = await onCall(deps, body, (doc, ctx, call) => {
    const workout = shortWorkout(doc, ctx, call);
    const moment = { day: workout ? dayName(doc, workout) : undefined, isEarly: !isDemo(doc) && !!doc.profile && !isEvening(ctx.now, doc.profile.timeZone) };
    return { doc, result: { userId: doc.userId, workout, moment, before: saidBefore(call, key) } };
  });
  if (!found.workout) return { ok: false, say: "I could not save that. You can change it in the app." };
  if (pain === "ask") return { ok: false, say: ASK_ABOUT_PAIN };
  if (found.before) return found.before;

  const heard = await ask(deps, found.userId, told, found.workout, found.moment);
  if (heard?.hasPain) return { ok: false, say: ASK_ABOUT_PAIN };
  return onCall(deps, body, (doc, ctx, call) => {
    const workout = shortWorkout(doc, ctx, call);
    const say = shortAnswer(doc, workout ? nextAfter(doc, ctx, workout) : undefined, ctx, heard?.rest ?? undefined);
    return saveByVoice(doc, ctx, call, { key, entries: heard?.entries ?? [], felt: heard?.felt ?? null, say });
  });
}

async function ask(deps: AdviceDeps, userId: string, told: Told, workout: Workout, moment: Moment) {
  if (!told.sets && !told.feeling) return null;
  try {
    await countToday(deps.rate, "advice", userId, ADVICE_A_DAY.person);
    await countToday(deps.rate, "advices", "app", ADVICE_A_DAY.app);
    return await askForAdvice(deps.model, told, workout, moment);
  } catch (error) {
    // Over a limit, too slow or unreadable. The adapter has logged the reason, without the words.
    if (error instanceof DomainError && ["RATE_LIMITED", "UPSTREAM"].includes(error.code)) return null;
    throw error;
  }
}
