import { FinishRequest } from "@/contracts/calls";
import { getCallDeps } from "@/server/calls";
import { json, route } from "@/server/http";
import { finish } from "@/services/calls";

export const POST = route({ name: "/api/v1/calls/{id}/finish", signedIn: true, body: FinishRequest }, async ({ actor, body, params }) => 
  json(await finish(getCallDeps(), actor, { callId: String(params.id), ...body })),
);
