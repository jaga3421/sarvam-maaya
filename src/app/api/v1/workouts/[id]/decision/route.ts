import { DecisionRequest } from "@/contracts/workouts";
import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { decide } from "@/services/workouts";

export const POST = route({ name: "/api/v1/workouts/{id}/decision", signedIn: true, body: DecisionRequest }, async ({ actor, body, params }) =>
  json(await decide(getDeps(), actor, { workoutId: String(params.id), decision: body })),
);
