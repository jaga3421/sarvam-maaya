import { InviteRequest } from "@/contracts/invite";
import { seal, setCookie } from "@/server/cookies";
import { empty, route } from "@/server/http";
import { checkInvite, inviteMark } from "@/server/invite";

export const POST = route({ name: "/api/v1/invite", signedIn: false, body: InviteRequest }, async ({ request, body }) => {
  await checkInvite(request, body.code);
  const response = empty();
  response.headers.append("Set-Cookie", setCookie(request, "maaya_invite", seal({ inv: inviteMark() })));
  return response;
});
