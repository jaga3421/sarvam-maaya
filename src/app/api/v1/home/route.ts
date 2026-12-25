import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { getHome } from "@/services/home";

export const GET = route({ name: "/api/v1/home", signedIn: true }, async ({ actor }) => json(await getHome(getDeps(), actor)));
