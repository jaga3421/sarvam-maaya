import { fakePainSense } from "@/adapters/sarvam/fake";
import { sarvamPainSense } from "@/adapters/sarvam/pain-sense";
import type { PainSenseDeps } from "@/services/pain-sense";
import { getConfig } from "./config";
import { getStores } from "./container";
import { countForAddress } from "./limits";

/** The fake when there is no key to use. */
export function getPainSenseDeps(request: Request): PainSenseDeps {
  const { sarvamApiKey } = getConfig();
  return {
    store: getStores().store, rate: getStores().rate, countForAddress: () => countForAddress(request, "notes"),
    painSense: sarvamApiKey === null ? fakePainSense : sarvamPainSense(sarvamApiKey),
  };
}
