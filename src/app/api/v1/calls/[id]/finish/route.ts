import { FinishRequest } from "@/contracts/calls";
import { runAfter } from "@/server/after";
import { getCallDeps } from "@/server/calls";
import { json, route } from "@/server/http";
import { getResultDeps } from "@/server/voice";
import { collectResults } from "@/services/call-results";
import { finish } from "@/services/calls";

/** The voice service is asked twice after the reply, with more than two minutes of waiting. */
export const maxDuration = 240;

export const POST = route({ name: "/api/v1/calls/{id}/finish", signedIn: true, body: FinishRequest }, async ({ actor, body, params }) => {
  const { transcript: words, ...end } = body;
  const callId = String(params.id);
  const { saved, mayTellMore } = await finish(getCallDeps(), actor, { callId, ...end });
  if (mayTellMore) runAfter("call-results", () => collectResults(getResultDeps(), { userId: actor.userId, callId, words }));
  return json(saved);
});
