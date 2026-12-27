import type { StepsReply } from "@/contracts/steps";
import { DomainError } from "@/domain/errors";
import { howTo } from "@/domain/library/how-to";
import { hideNames, isLive, type LiveLanguage, problemWith, showNames } from "@/domain/library/own-language";
import type { Id } from "@/domain/types";
import type { RateStore } from "@/ports/rate";
import type { Actor, UserStore } from "@/ports/store";
import type { Translator } from "@/ports/translator";
import { countToday } from "./daily";

/** A workout has at most eight moves. [TUNE] */
const A_DAY = { person: 60, app: 1_500 };

export interface StepsDeps { store: Pick<UserStore, "read">; translator: Translator; rate: RateStore; countForAddress: () => Promise<unknown> }

/** Our own lines in this language. A line that our check refuses is null. */
async function linesIn(translator: Translator, english: readonly string[], code: LiveLanguage): Promise<(string | null)[]> {
  const reply = (await translator.translate(english.map(hideNames).join("\n"), code)).normalize("NFC").trim().split(/\n+/);
  return english.map((text, i) => {
    const own = reply.length === english.length ? showNames(reply[i]!.trim(), text) : "";
    return problemWith(own, text, code) ? null : own;
  });
}

/**
 * How to do one move of a workout, translated now, for the languages that have no prepared texts. Only our own fixed
 * texts are sent, never a word of the person. A number, a joint or a move name that is wrong in the translation can hurt
 * somebody, so each line is checked, and a move is never half in one language and half in the other.
 */
export async function stepsInOwnLanguage(
  { store, translator, rate, countForAddress }: StepsDeps, actor: Actor & { kind: "user" }, { workoutId, exerciseId }: { workoutId: Id; exerciseId: string },
): Promise<StepsReply> {
  const doc = await store.read(actor);
  if (!doc) throw new DomainError("NOT_SIGNED_IN");
  const item = doc.workouts.find(({ id }) => id === workoutId)?.items.find((move) => move.exerciseId === exerciseId);
  const words = item && doc.profile && howTo(item, doc.profile.equipment);
  if (!words) throw new DomainError("NOT_FOUND");
  const { code } = doc.profile!.language;
  if (!isLive(code)) return { own: null };
  // The person comes first, so that one of them cannot use up a shared address.
  await countToday(rate, "steps", actor.userId, A_DAY.person);
  await countForAddress();
  await countToday(rate, "steps-all", "app", A_DAY.app);

  const english = [...words.steps, words.cue];
  const together = await linesIn(translator, english, code);
  // Alone, a line often comes out right.
  const lines = await Promise.all(together.map(async (line, i) => line ?? (await linesIn(translator, [english[i]!], code))[0]!));
  const own = lines.filter((line) => line !== null);
  return { own: own.length === english.length ? { steps: own.slice(0, -1), cue: own.at(-1)! } : null };
}
