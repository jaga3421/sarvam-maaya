import { RespondRequest } from "@/contracts/calls";
import { runAfter } from "@/server/after";
import { getCallDeps } from "@/server/calls";
import { json, route } from "@/server/http";
import { respond } from "@/services/calls";
import { endRing } from "@/services/ring";

/** Long enough for the pushes that end the ring on other devices. */
export const maxDuration = 30;

export const POST = route({ name: "/api/v1/calls/{id}/respond", signedIn: true, body: RespondRequest }, async ({ actor, body, params }) => {
  const [deps, callId] = [getCallDeps(), String(params.id)];
  const saved = await respond(deps, actor, { callId, ...body });
  runAfter("ring-over", () => endRing(deps, actor.userId, callId));
  return json(saved);
});
