import type { ActiveCall } from "@/contracts/calls";
import { json, route } from "@/server/http";
import { getVoiceDeps } from "@/server/voice";
import { getActive } from "@/services/ring";
import { withMic } from "@/services/voice";

export const GET = route({ name: "/api/v1/calls/active", signedIn: true }, async ({ actor, request }) => {
  const deps = getVoiceDeps();
  const canRing = new URL(request.url).searchParams.get("ring") !== "0";
  const { call, urgentCallId } = await getActive(deps, actor, { canRing });
  return json({ call: await withMic(deps, actor, call), urgentCallId } satisfies ActiveCall);
});
