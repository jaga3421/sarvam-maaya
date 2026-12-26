import { fakePainSense } from "@/adapters/sarvam/fake";
import { sarvamPainSense } from "@/adapters/sarvam/pain-sense";
import type { PainSenseDeps } from "@/services/pain-sense";
import { getConfig } from "./config";
import { getStores } from "./container";

/** The fake when there is no key to use. */
export function getPainSenseDeps(): PainSenseDeps {
  const { sarvamApiKey } = getConfig();
  return { rate: getStores().rate, painSense: sarvamApiKey === null ? fakePainSense : sarvamPainSense(sarvamApiKey) };
}
