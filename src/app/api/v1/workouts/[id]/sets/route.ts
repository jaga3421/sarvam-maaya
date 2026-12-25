import { SetRequest } from "@/contracts/workouts";
import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { recordSet } from "@/services/workouts";

export const POST = route({ name: "/api/v1/workouts/{id}/sets", signedIn: true, body: SetRequest }, async ({ actor, body, params }) =>
  json(await recordSet(getDeps(), actor, { workoutId: String(params.id), set: body })),
);
