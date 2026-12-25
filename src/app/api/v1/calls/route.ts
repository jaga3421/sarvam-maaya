import { CreateCall } from "@/contracts/calls";
import { runAfter } from "@/server/after";
import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { createCall, ringAfter } from "@/services/ring";

/** Long enough for the longest delay and the pushes after it. */
export const maxDuration = 180;

export const POST = route({ name: "/api/v1/calls", signedIn: true, body: CreateCall }, async ({ actor, body }) => {
  const deps = getDeps();
  const created = await createCall(deps, actor, body);
  runAfter("ring", () => ringAfter(deps, actor.userId, created.call.id, body.delaySeconds));
  return json(created, 202);
});
