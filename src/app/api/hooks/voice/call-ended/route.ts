import { voiceHook } from "@/server/voice";
import { callEnded } from "@/services/voice-hooks";

export const POST = voiceHook("/api/hooks/voice/call-ended", callEnded);
