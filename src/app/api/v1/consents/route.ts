import { ConsentRequest } from "@/contracts/profile";
import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { setConsent } from "@/services/profile";

export const POST = route({ name: "/api/v1/consents", signedIn: true, body: ConsentRequest }, async ({ actor, body }) =>
  json(await setConsent(getDeps(), actor, body)),
);
