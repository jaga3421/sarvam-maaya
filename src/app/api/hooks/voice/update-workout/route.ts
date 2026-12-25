import { voiceHook } from "@/server/voice";
import { updateWorkout } from "@/services/voice-hooks";

export const POST = voiceHook("/api/hooks/voice/update-workout", updateWorkout);
