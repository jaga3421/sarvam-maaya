import { sarvamDictate } from "@/adapters/sarvam/dictate";
import { fakeDictate } from "@/adapters/sarvam/fake";
import { VOICES } from "@/adapters/sarvam/voices";
import { NOTE_BYTES, NOTE_TYPES } from "@/contracts/logs";
import { DomainError } from "@/domain/errors";
import type { Actor } from "@/ports/store";
import { hearTalk, type HearDeps, type TalkDeps, type TalkSpeechDeps } from "@/services/talk";
import { getCallDeps, lines } from "./calls";
import { getConfig } from "./config";
import { getDeps, getStores } from "./container";
import { readBody } from "./http";
import { getLanguageModel } from "./language";
import { countForAddress } from "./limits";
import { getPainSenseDeps } from "./pain-sense";

function getHearDeps(request: Request): HearDeps {
  const { sarvamApiKey } = getConfig();
  return {
    ...getDeps(), rate: getStores().rate, countForAddress: () => countForAddress(request, "talkVoices"),
    dictate: sarvamApiKey === null ? fakeDictate : sarvamDictate(sarvamApiKey),
  };
}

export const getTalkDeps = (request: Request): TalkDeps => ({
  ...getDeps(), rate: getStores().rate, countForAddress: () => countForAddress(request, "talks"),
  model: getLanguageModel(), painSense: getPainSenseDeps(request).painSense, lines, voices: Object.keys(VOICES),
});

export const getTalkSpeechDeps = (request: Request): TalkSpeechDeps =>
  ({ ...getCallDeps(), countForAddress: () => countForAddress(request, "speeches") });

/** The recording is in the body as it is, and exists only until the answer. */
export async function readTalk(request: Request, actor: Actor & { kind: "user" }) {
  const sent = request.headers.get("content-type")?.split(";")[0]!.trim().toLowerCase();
  const type = NOTE_TYPES.find((one) => one === sent);
  if (!type) throw new DomainError("UNSUPPORTED_MEDIA");
  const workoutId = new URL(request.url).searchParams.get("workout") || null;
  const audio = new Uint8Array(await readBody(request, NOTE_BYTES));
  return hearTalk(getHearDeps(request), actor, { workoutId, audio, type });
}
