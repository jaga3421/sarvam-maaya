import { AnswerRequest } from "@/contracts/calls";
import { getCallDeps } from "@/server/calls";
import { json, route } from "@/server/http";
import { answer } from "@/services/calls";

export const POST = route({ name: "/api/v1/calls/{id}/answer", signedIn: true, body: AnswerRequest }, async ({ actor, body, params }) => 
  json(await answer(getCallDeps(), actor, { callId: String(params.id), ...body })),
);
