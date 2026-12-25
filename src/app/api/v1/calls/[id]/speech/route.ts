import { SpeechRequest } from "@/contracts/calls";
import { getCallDeps } from "@/server/calls";
import { route } from "@/server/http";
import { speech } from "@/services/calls";

export const POST = route({ name: "/api/v1/calls/{id}/speech", signedIn: true, body: SpeechRequest }, async ({ actor, body, params }) => {
  const sound = await speech(getCallDeps(), actor, { callId: String(params.id), ...body });
  return new Response(sound, { headers: { "Content-Type": "audio/mpeg" } });
});
