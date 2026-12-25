import { PainRequest } from "@/contracts/workouts";
import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { report } from "@/services/pain";

export const POST = route({ name: "/api/v1/pain", signedIn: true, body: PainRequest }, async ({ actor, body }) =>
  json(await report(getDeps(), actor, body)),
);
