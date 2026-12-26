import { sarvamDictate } from "@/adapters/sarvam/dictate";
import { fakeDictate } from "@/adapters/sarvam/fake";
import { NOTE_BYTES, NOTE_TYPES } from "@/contracts/logs";
import { DomainError } from "@/domain/errors";
import type { Actor } from "@/ports/store";
import { type NoteDeps, parseVoiceNote } from "@/services/logs";
import { getConfig } from "./config";
import { getDeps, getStores } from "./container";
import { readBody } from "./http";
import { countForAddress } from "./limits";

function getNoteDeps(request: Request): NoteDeps {
  const { sarvamApiKey } = getConfig();
  return {
    ...getDeps(), rate: getStores().rate, countForAddress: () => countForAddress(request, "voiceNotes"),
    dictate: sarvamApiKey === null ? fakeDictate : sarvamDictate(sarvamApiKey),
  };
}

/** The recording is in the body as it is, and exists only until the answer. */
export async function readVoiceNote(request: Request, actor: Actor & { kind: "user" }) {
  const sent = request.headers.get("content-type")?.split(";")[0]!.trim().toLowerCase();
  const type = NOTE_TYPES.find((one) => one === sent);
  if (!type) throw new DomainError("UNSUPPORTED_MEDIA");
  const workoutId = new URL(request.url).searchParams.get("workout") ?? "";
  const audio = new Uint8Array(await readBody(request, NOTE_BYTES));
  return parseVoiceNote(getNoteDeps(request), actor, { workoutId, audio, type });
}
