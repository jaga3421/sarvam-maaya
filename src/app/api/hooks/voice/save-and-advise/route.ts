import { getAdviceDeps, voiceHook } from "@/server/voice";
import { saveAndAdvise } from "@/services/advice";

export const POST = voiceHook("/api/hooks/voice/save-and-advise", (deps, body) => saveAndAdvise({ ...deps, ...getAdviceDeps() }, body));
