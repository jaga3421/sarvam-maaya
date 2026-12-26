import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { removeSet } from "@/services/workouts";

/** Takes back a typed set. One that is not there any more is no error. */
export const DELETE = route({ name: "/api/v1/workouts/{id}/sets/{setId}", signedIn: true }, async ({ actor, params }) =>
  json(await removeSet(getDeps(), actor, { workoutId: String(params.id), setId: String(params.setId) })),
);
