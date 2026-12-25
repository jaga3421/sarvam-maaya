import { ProfileInput } from "@/contracts/profile";
import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { getProfile, saveProfile } from "@/services/profile";

const name = "/api/v1/profile";

export const GET = route({ name, signedIn: true }, async ({ actor }) => json(await getProfile(getDeps(), actor)));

export const PUT = route({ name, signedIn: true, body: ProfileInput }, async ({ actor, body }) =>
  json(await saveProfile(getDeps(), actor, body)),
);
