import { PainNote } from "@/contracts/notes";
import { json, route } from "@/server/http";
import { getPainSenseDeps } from "@/server/pain-sense";
import { soundsLikePain } from "@/services/pain-sense";

export const POST = route({ name: "/api/v1/notes/pain", signedIn: true, body: PainNote }, async ({ request, actor, body }) =>
  json(await soundsLikePain(getPainSenseDeps(request), actor, body.note)));
