import { fakeHearing } from "@/adapters/sarvam/fake";
import { sarvamHearing } from "@/adapters/sarvam/hearing";
import type { CommandDeps } from "@/services/commands";
import { getConfig } from "./config";
import { getDeps, getStores } from "./container";
import { countForAddress } from "./limits";

/** The fake when there is no key to use. */
export function getCommandDeps(request: Request): CommandDeps {
  const { sarvamApiKey } = getConfig();
  return {
    ...getDeps(), rate: getStores().rate, countForAddress: () => countForAddress(request, "commands"),
    hearing: sarvamApiKey === null ? fakeHearing : sarvamHearing(sarvamApiKey),
  };
}
