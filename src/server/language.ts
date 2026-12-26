import { fakeLanguageModel } from "@/adapters/sarvam/fake";
import { sarvamLanguageModel } from "@/adapters/sarvam/language-model";
import type { LanguageModel } from "@/ports/language-model";
import type { LanguageDeps } from "@/services/language";
import { getConfig } from "./config";
import { getDeps, getStores } from "./container";
import { countForAddress } from "./limits";

/** The one language model of the app. The fake when there is no key to use. */
export function getLanguageModel(): LanguageModel {
  const { sarvamApiKey } = getConfig();
  return sarvamApiKey === null ? fakeLanguageModel : sarvamLanguageModel(sarvamApiKey);
}

export function getLanguageDeps(request: Request): LanguageDeps {
  return {
    ...getDeps(), rate: getStores().rate, countForAddress: () => countForAddress(request, "language"),
    model: getLanguageModel(),
  };
}

/** For the timer, which serves everybody from one address. */
export const getTimerLanguageDeps = (): LanguageDeps =>
  ({ ...getDeps(), rate: getStores().rate, countForAddress: async () => undefined, model: getLanguageModel() });
