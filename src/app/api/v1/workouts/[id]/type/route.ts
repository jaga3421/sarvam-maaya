import { TypeRequest } from "@/contracts/workouts";
import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { changeType } from "@/services/workouts";

export const POST = route({ name: "/api/v1/workouts/{id}/type", signedIn: true, body: TypeRequest }, async ({ actor, body, params }) =>
  json(await changeType(getDeps(), actor, { workoutId: String(params.id), ...body })),
);
