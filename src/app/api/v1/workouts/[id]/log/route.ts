import { LogRequest } from "@/contracts/workouts";
import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { confirmLog } from "@/services/workouts";

export const POST = route({ name: "/api/v1/workouts/{id}/log", signedIn: true, body: LogRequest }, async ({ actor, body, params }) =>
  json(await confirmLog(getDeps(), actor, { workoutId: String(params.id), log: body })),
);
