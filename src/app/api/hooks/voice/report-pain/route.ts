import { voiceHook } from "@/server/voice";
import { reportPain } from "@/services/voice-hooks";

export const POST = voiceHook("/api/hooks/voice/report-pain", reportPain);
