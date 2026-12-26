import { AnswerRequest } from "@/contracts/calls";
import { runAfter } from "@/server/after";
import { getCallDeps } from "@/server/calls";
import { json, route } from "@/server/http";
import { answer } from "@/services/calls";
import { endRing } from "@/services/ring";

/** Long enough for the pushes that end the ring on other devices. */
export const maxDuration = 30;

export const POST = route({ name: "/api/v1/calls/{id}/answer", signedIn: true, body: AnswerRequest }, async ({ actor, body, params }) => {
  const [deps, callId] = [getCallDeps(), String(params.id)];
  const ticket = await answer(deps, actor, { callId, ...body });
  // A step down to the script belongs to a call that has been answered before.
  if (!body.fallbackFrom) runAfter("ring-over", () => endRing(deps, actor.userId, callId));
  return json(ticket);
});
