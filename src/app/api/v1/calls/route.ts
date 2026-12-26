import { CreateCall } from "@/contracts/calls";
import { runAfter } from "@/server/after";
import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { countRing } from "@/server/limits";
import { getLanguageDeps } from "@/server/language";
import { prepareLine, prepareTips } from "@/services/language";
import { createCall, ringAfter } from "@/services/ring";

/** Long enough for the longest delay and the pushes after it. */
export const maxDuration = 180;

export const POST = route({ name: "/api/v1/calls", signedIn: true, body: CreateCall }, async ({ request, actor, body }) => {
  const deps = getDeps();
  const counted = await countRing(actor.userId);
  const created = await createCall(deps, actor, body).catch(async (error: unknown) => {
    // Refused, so nothing will ring.
    await counted.undo();
    throw error;
  });
  runAfter("ring", () => ringAfter(deps, actor.userId, created.call.id, body.delaySeconds));
  // Beside the ring, which never waits for it.
  runAfter("coach-line", () => prepareLine(getLanguageDeps(request), actor.userId, created.call.id));
  runAfter("tips", () => prepareTips(getLanguageDeps(request), actor.userId, created.call.id));
  return json(created, 202);
});
