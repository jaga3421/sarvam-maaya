import { json, route } from "@/server/http";
import { getVoiceDeps } from "@/server/voice";
import { getLive } from "@/services/home";
import { withMic } from "@/services/voice";

/** The address may name a call. Only one can ring or run, so the name changes nothing and is not read. */
export const GET = route({ name: "/api/v1/live", signedIn: true }, async ({ actor }) => {
  const deps = getVoiceDeps();
  const live = await getLive(deps, actor);
  return json({ ...live, call: await withMic(deps, actor, live.call) });
});
