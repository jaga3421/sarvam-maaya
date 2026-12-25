import { StartRequest } from "@/contracts/workouts";
import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { start } from "@/services/workouts";

export const POST = route({ name: "/api/v1/workouts/{id}/start", signedIn: true, body: StartRequest }, async ({ actor, body, params }) =>
  json(await start(getDeps(), actor, { workoutId: String(params.id), ...body })),
);
