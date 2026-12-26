import { SpeechRequest } from "@/contracts/calls";
import { getCallDeps } from "@/server/calls";
import { route } from "@/server/http";
import { countForAddress } from "@/server/limits";
import { speech } from "@/services/calls";

export const POST = route({ name: "/api/v1/calls/{id}/speech", signedIn: true, body: SpeechRequest }, async ({ request, actor, body, params }) => {
  const deps = { ...getCallDeps(), countForAddress: () => countForAddress(request, "speeches") };
  const sound = await speech(deps, actor, { callId: String(params.id), ...body });
  return new Response(sound, { headers: { "Content-Type": "audio/mpeg" } });
});
