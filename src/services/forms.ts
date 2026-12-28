import { z } from "zod";
import type { FormHeard, FormReply, FormRequest } from "@/contracts/forms";
import { isPiece } from "@/domain/commands";
import { DomainError } from "@/domain/errors";
import type { FormPage } from "@/domain/form-fields";
import { painWords } from "@/domain/pain-words";
import { checkForm, FORM_CHOICES, FORM_TERMS, formInput, formRules, type RawForm, type RawForms, speechCode } from "@/domain/spoken-form";
import { localDate } from "@/domain/time";
import type { Instant, LanguageCode, LocalDate } from "@/domain/types";
import type { Hearing } from "@/ports/hearing";
import type { LanguageModel } from "@/ports/language-model";
import type { RateStore } from "@/ports/rate";
import type { Actor } from "@/ports/store";
import { countToday } from "./daily";
import type { Deps } from "./deps";

/** [TUNE] */
const PIECES_A_DAY = { person: 150, app: 4_000 };
const READS_A_DAY = { person: 120, app: 3_000 };
export const FORM_SECONDS = 12;
const READ_WAIT_MS = 8_000;

const amount = z.number().nullable();
const text = z.string().nullable();
const yes = z.boolean().nullable();
const oneOf = <T extends string>(all: readonly [T, ...T[]] | readonly T[]) => z.enum(all as readonly [T, ...T[]]);
/**
 * The shape of a reply. The rules check what is in it. `understood` comes first, so that names and numbers are read with
 * care, and nobody uses it. For the other two pages it made the answers worse.
 */
export const FORM_REPLIES: { [Page in FormPage]: z.ZodType<RawForms[Page]> } = {
  about: z.object({ understood: z.string(), name: text, born_day: amount, born_month: amount, born_year: amount, place: text }),
  body: z.object({ understood: z.string(), height_cm: amount, feet: amount, inches: amount, weight_kg: amount, weight_lb: amount, waist_cm: amount }),
  training: z.object({
    language: oneOf(FORM_CHOICES.languages).nullable(), mixed: yes, experience: oneOf(FORM_CHOICES.experience).nullable(),
    equipment: z.array(oneOf(FORM_CHOICES.equipment)).nullable(), weight_kg: amount, goals: z.array(oneOf(FORM_CHOICES.goals)).nullable(),
    food: oneOf(FORM_CHOICES.food).nullable(), hurts: z.array(oneOf(FORM_CHOICES.areas)).nullable(),
  }),
  times: z.object({
    workout: text, call_before: text, minutes_before: amount, minutes_after: amount, rest_days: z.array(z.number()).nullable(), voice_help: yes, has_plan: yes,
  }),
};

type User = Actor & { kind: "user" };
type Limited = Pick<Deps, "store"> & { rate: RateStore; countForAddress: () => Promise<unknown> };
export type FormHearDeps = Limited & { hearing: Hearing };
export type FormReadDeps = Limited & Pick<Deps, "clock"> & { model: LanguageModel };

/** Somebody who has no profile yet may use it. A session can outlive its person, and then nothing is sent. */
async function needPerson({ store }: Limited, actor: User): Promise<void> {
  if ((await store.read(actor)) === null) throw new DomainError("NOT_SIGNED_IN");
}

/** The person comes first, so that one of them cannot use up a shared address. */
async function count({ rate, countForAddress }: Limited, { userId }: User, name: [person: string, app: string], most: { person: number; app: number }): Promise<void> {
  await countToday(rate, name[0], userId, most.person);
  await countForAddress();
  await countToday(rate, name[1], "app", most.app);
}

/** The words in a piece of speech. Saves nothing. */
export async function hearForm(deps: FormHearDeps, actor: User, { lang, audio }: { lang: LanguageCode; audio: Uint8Array<ArrayBuffer> }): Promise<FormHeard> {
  await needPerson(deps, actor);
  if (!isPiece(audio, FORM_SECONDS)) throw new DomainError("UNSUPPORTED_MEDIA");
  await count(deps, actor, ["form-hear", "form-hears"], PIECES_A_DAY);
  return { words: (await deps.hearing.hear(audio, FORM_TERMS, speechCode(lang))).trim() };
}

function todayIn(timeZone: string, now: Instant): LocalDate {
  try {
    return localDate(now, timeZone);
  } catch {
    throw new DomainError("INVALID_INPUT", { fields: ["timeZone"] });
  }
}

/** What the words say for one page of the setup. Saves nothing: the person sees it in the form first. */
export async function readForm(deps: FormReadDeps, actor: User, { page, words, timeZone }: FormRequest): Promise<FormReply> {
  // Before every limit: this costs nothing, and nobody in danger may hear "too many tries".
  if (painWords(words)?.urgent) return { fields: {}, isUrgent: true };
  const today = todayIn(timeZone, deps.clock());
  await needPerson(deps, actor);
  await count(deps, actor, ["form-read", "form-reads"], READS_A_DAY);
  const raw = await deps.model.ask<RawForm>({
    job: "spoken-form", rules: formRules(page), input: formInput(words, today), reply: FORM_REPLIES[page], effort: "fast", waitMs: READ_WAIT_MS,
  });
  return { fields: checkForm(page, raw, words, today), isUrgent: false };
}
