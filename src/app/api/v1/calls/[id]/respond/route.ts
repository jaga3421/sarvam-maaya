import { RespondRequest } from "@/contracts/calls";
import { getCallDeps } from "@/server/calls";
import { json, route } from "@/server/http";
import { respond } from "@/services/calls";

export const POST = route({ name: "/api/v1/calls/{id}/respond", signedIn: true, body: RespondRequest }, async ({ actor, body, params }) => 
  json(await respond(getCallDeps(), actor, { callId: String(params.id), ...body })),
);
