import { SessionRequest, type SessionStarted } from "@/contracts/session";
import { DomainError } from "@/domain/errors";
import { getDeps } from "@/server/container";
import { seal, setCookie } from "@/server/cookies";
import { empty, json, route } from "@/server/http";
import { countForAddress, countNewPerson } from "@/server/limits";
import { isInvited } from "@/server/session";
import { startSession } from "@/services/session";

const name = "/api/v1/session";

export const POST = route({ name, signedIn: false, body: SessionRequest }, async ({ request, body }) => {
  if (!(await isInvited(request))) throw new DomainError("FORBIDDEN");
  // Each new person has limits of their own, so making new ones has a limit too.
  await countForAddress(request, "sessions");
  await countNewPerson();
  const { userId, next } = await startSession(getDeps(), body.persona);
  const response = json({ next } satisfies SessionStarted, 201);
  response.headers.append("Set-Cookie", setCookie(request, "maaya_session", seal({ uid: userId })));
  return response;
});

/** Needs no session, so that leaving twice, or with an old cookie, works too. */
export const DELETE = route({ name, signedIn: false }, async ({ request }) => {
  const response = empty();
  response.headers.append("Set-Cookie", setCookie(request, "maaya_session", null));
  return response;
});
