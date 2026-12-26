import { DeleteRequest } from "@/contracts/me";
import { DomainError } from "@/domain/errors";
import { forgetSession, isStillSignedIn } from "@/server/auth";
import { getConfig } from "@/server/config";
import { getDeps } from "@/server/container";
import { setCookie } from "@/server/cookies";
import { empty, route } from "@/server/http";
import { deleteMe } from "@/services/me";

const messages = { CALL_BUSY: "You are in a call. End it first." };

/** Deletes the person's data for good. The invite stays, so that they can start again. */
export const DELETE = route({ name: "/api/v1/me", signedIn: true, body: DeleteRequest, messages }, async ({ request, actor }) => {
  // Asked at Supabase itself, because this cannot be taken back.
  if (!(await isStillSignedIn())) throw new DomainError("NOT_SIGNED_IN");
  await deleteMe(getDeps(), actor);
  // Not endSession: there is no account any more that could be signed out.
  if (getConfig().supabase) {
    await forgetSession();
    return empty();
  }
  const response = empty();
  response.headers.append("Set-Cookie", setCookie(request, "maaya_session", null));
  return response;
});
