import { fakeTranslator } from "@/adapters/sarvam/fake";
import { sarvamTranslate } from "@/adapters/sarvam/translate";
import type { StepsDeps } from "@/services/steps";
import { getConfig } from "./config";
import { getStores } from "./container";
import { countForAddress } from "./limits";

/** The fake when there is no key to use. */
export function getStepsDeps(request: Request): StepsDeps {
  const { sarvamApiKey } = getConfig();
  return {
    store: getStores().store, rate: getStores().rate, countForAddress: () => countForAddress(request, "steps"),
    translator: sarvamApiKey === null ? fakeTranslator : { translate: sarvamTranslate(sarvamApiKey) },
  };
}
