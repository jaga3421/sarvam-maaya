import { SpeechRequest } from "@/contracts/calls";
import { route } from "@/server/http";
import { getTalkSpeechDeps } from "@/server/talk";
import { speakTalk } from "@/services/talk";

export const maxDuration = 30;

export const POST = route({ name: "/api/v1/talk/speech", signedIn: true, body: SpeechRequest }, async ({ request, actor, body }) =>
  new Response(await speakTalk(getTalkSpeechDeps(request), actor, body), { headers: { "Content-Type": "audio/mpeg" } }));
