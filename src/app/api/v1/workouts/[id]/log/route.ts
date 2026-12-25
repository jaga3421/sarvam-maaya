import { LogRequest } from "@/contracts/workouts";
import { runAfter } from "@/server/after";
import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { RING_AFTER_LOG_SECONDS, ringAfter } from "@/services/ring";
import { confirmLog } from "@/services/workouts";

export const maxDuration = 180;

export const POST = route({ name: "/api/v1/workouts/{id}/log", signedIn: true, body: LogRequest }, async ({ actor, body, params }) => {
  const deps = getDeps();
  const saved = await confirmLog(deps, actor, { workoutId: String(params.id), log: body });
  const { postCallId } = saved;
  if (postCallId) runAfter("ring", () => ringAfter(deps, actor.userId, postCallId, RING_AFTER_LOG_SECONDS));
  return json(saved);
});
