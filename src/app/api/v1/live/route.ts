import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { getLive } from "@/services/home";

/** The address may name a call. Only one can ring or run, so the name changes nothing and is not read. */
export const GET = route({ name: "/api/v1/live", signedIn: true }, async ({ actor }) => json(await getLive(getDeps(), actor)));
