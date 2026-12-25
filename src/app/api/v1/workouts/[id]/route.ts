import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { getWorkout } from "@/services/home";

export const GET = route({ name: "/api/v1/workouts/{id}", signedIn: true }, async ({ actor, params }) =>
  json(await getWorkout(getDeps(), actor, String(params.id))),
);
