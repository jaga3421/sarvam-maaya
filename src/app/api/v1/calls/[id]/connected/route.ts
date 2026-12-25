import { ConnectedRequest } from "@/contracts/calls";
import { getCallDeps } from "@/server/calls";
import { empty, route } from "@/server/http";
import { connected } from "@/services/calls";

export const POST = route({ name: "/api/v1/calls/{id}/connected", signedIn: true, body: ConnectedRequest }, async ({ actor, body, params }) => {
  await connected(getCallDeps(), actor, { callId: String(params.id), ...body });
  return empty();
});
