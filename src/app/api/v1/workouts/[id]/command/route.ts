import { type CommandHeard, PIECE_BYTES } from "@/contracts/commands";
import { getCommandDeps } from "@/server/commands";
import { json, readBody, route } from "@/server/http";
import { hearCommand } from "@/services/commands";

export const maxDuration = 10;

/** The sound is in the body as it is, and exists only until the answer. */
export const POST = route({ name: "/api/v1/workouts/{id}/command", signedIn: true }, async ({ request, actor, params }) => {
  const audio = new Uint8Array(await readBody(request, PIECE_BYTES));
  return json((await hearCommand(getCommandDeps(request), actor, { workoutId: String(params.id), audio })) satisfies CommandHeard);
});
