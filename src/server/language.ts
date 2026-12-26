import { fakeLanguageModel } from "@/adapters/sarvam/fake";
import { sarvamLanguageModel } from "@/adapters/sarvam/language-model";
import type { LanguageDeps } from "@/services/language";
import { getConfig } from "./config";
import { getDeps, getStores } from "./container";
import { countForAddress } from "./limits";

/** The one language model of the app. The fake when there is no key to use. */
export function getLanguageDeps(request: Request): LanguageDeps {
  const { sarvamApiKey } = getConfig();
  return {
    ...getDeps(), rate: getStores().rate, countForAddress: () => countForAddress(request, "language"),
    model: sarvamApiKey === null ? fakeLanguageModel : sarvamLanguageModel(sarvamApiKey),
  };
}
