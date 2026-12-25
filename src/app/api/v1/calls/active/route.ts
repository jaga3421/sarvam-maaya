import { json, route } from "@/server/http";
import { getVoiceDeps } from "@/server/voice";
import { getActive } from "@/services/ring";
import { withMic } from "@/services/voice";

export const GET = route({ name: "/api/v1/calls/active", signedIn: true }, async ({ actor }) => {
  const deps = getVoiceDeps();
  const { call } = await getActive(deps, actor);
  return json({ call: await withMic(deps, actor, call) });
});
