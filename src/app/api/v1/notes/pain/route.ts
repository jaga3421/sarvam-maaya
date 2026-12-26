import { PainNote } from "@/contracts/notes";
import { json, route } from "@/server/http";
import { getPainSenseDeps } from "@/server/pain-sense";
import { soundsLikePain } from "@/services/pain-sense";

export const POST = route({ name: "/api/v1/notes/pain", signedIn: true, body: PainNote }, async ({ actor, body }) =>
  json(await soundsLikePain(getPainSenseDeps(), actor, body.note)));
