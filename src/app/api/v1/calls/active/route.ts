import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { getActive } from "@/services/ring";

export const GET = route({ name: "/api/v1/calls/active", signedIn: true }, async ({ actor }) => json(await getActive(getDeps(), actor)));
