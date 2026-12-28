import { fakeHearing } from "@/adapters/sarvam/fake";
import { sarvamHearing } from "@/adapters/sarvam/hearing";
import type { FormHeard } from "@/contracts/forms";
import { pieceBytes } from "@/domain/commands";
import { DomainError } from "@/domain/errors";
import { LANGUAGE_NAMES } from "@/domain/library/names";
import type { LanguageCode } from "@/domain/types";
import type { Actor } from "@/ports/store";
import { FORM_SECONDS, type FormHearDeps, type FormReadDeps, hearForm } from "@/services/forms";
import { getConfig } from "./config";
import { getDeps, getStores } from "./container";
import { readBody } from "./http";
import { getLanguageModel } from "./language";
import { countForAddress } from "./limits";

function getHearDeps(request: Request): FormHearDeps {
  const { sarvamApiKey } = getConfig();
  return {
    ...getDeps(), rate: getStores().rate, countForAddress: () => countForAddress(request, "formVoices"),
    hearing: sarvamApiKey === null ? fakeHearing : sarvamHearing(sarvamApiKey),
  };
}

export const getFormReadDeps = (request: Request): FormReadDeps =>
  ({ ...getDeps(), rate: getStores().rate, countForAddress: () => countForAddress(request, "forms"), model: getLanguageModel() });

const isLanguage = (code: string | null): code is LanguageCode => code !== null && Object.hasOwn(LANGUAGE_NAMES, code);

/** The sound is in the body as it is, and exists only until the answer. */
export async function readPiece(request: Request, actor: Actor & { kind: "user" }): Promise<FormHeard> {
  const lang = new URL(request.url).searchParams.get("lang");
  if (!isLanguage(lang)) throw new DomainError("INVALID_INPUT", { fields: ["lang"] });
  const audio = new Uint8Array(await readBody(request, pieceBytes(FORM_SECONDS)));
  return hearForm(getHearDeps(request), actor, { lang, audio });
}
