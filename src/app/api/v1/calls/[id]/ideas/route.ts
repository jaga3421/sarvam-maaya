import { getCallDeps } from "@/server/calls";
import { json, route } from "@/server/http";
import { laterIdeas } from "@/services/calls";

/** Long enough to wait for the ideas once. */
export const maxDuration = 30;

export const POST = route({ name: "/api/v1/calls/{id}/ideas", signedIn: true }, async ({ actor, params }) => json(await laterIdeas(getCallDeps(), actor, { callId: String(params.id) })));
