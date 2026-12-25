import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { getCall } from "@/services/calls";

export const GET = route({ name: "/api/v1/calls/{id}", signedIn: true }, async ({ actor, params }) =>
  json(await getCall(getDeps(), actor, String(params.id))),
);
