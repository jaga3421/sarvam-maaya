import { z } from "zod";
import { AccountRequest, SessionRequest, type SessionStarted } from "@/contracts/session";
import { DomainError } from "@/domain/errors";
import { adoptSession, endSession, forgetSession, openAccount, protectSession, supabaseVisitor } from "@/server/auth";
import { getConfig } from "@/server/config";
import { getDeps, getDepsFor } from "@/server/container";
import { seal, setCookie } from "@/server/cookies";
import { checkPerson, empty, json, route } from "@/server/http";
import { endOthers } from "@/server/ended";
import { countForAddress, countNewPerson } from "@/server/limits";
import { getActor, isInvited } from "@/server/session";
import { removeAllDevices } from "@/services/devices";
import { openPerson, startSession } from "@/services/session";

const name = "/api/v1/session";

/** Each new person has limits of their own, so making new ones has a limit too. */
async function countNew(request: Request): Promise<void> {
  await countForAddress(request, "sessions");
  await countNewPerson();
}

/**
 * Starts as a guest, or with an account. With Supabase the browser signs in there first: a guest without a name, and
 * everybody else with their password, which never comes here. NOT_SIGNED_IN tells a guest's browser to do so, and takes
 * away what is left of an older session, which a script could not replace.
 */
export const POST = route({ name, signedIn: false, body: z.union([SessionRequest, AccountRequest]) }, async ({ request, body }) => {
  if (!(await isInvited(request))) throw new DomainError("FORBIDDEN");
  const { supabase } = getConfig();
  if ("accessToken" in body) {
    if (!supabase) throw new DomainError("FORBIDDEN");
    const opened = await openAccount(supabase, body);
    if (!opened) throw new DomainError("NOT_SIGNED_IN");
    const { next, isNew } = await openPerson(getDepsFor(opened.jar), { kind: "user", userId: opened.visitor.userId }, { kind: "real" }, () => countNew(request));
    // Only now, so that a refused try leaves whoever is here alone.
    await adoptSession(supabase, opened);
    return json({ next } satisfies SessionStarted, isNew ? 201 : 200);
  }
  if (!supabase) {
    await countNew(request);
    const { userId, next } = await startSession(getDeps(), body.persona);
    const response = json({ next } satisfies SessionStarted, 201);
    response.headers.append("Set-Cookie", setCookie(request, "maaya_session", seal({ uid: userId })));
    return response;
  }

  try {
    const visitor = await supabaseVisitor(supabase);
    // An account of a real person never becomes a sample.
    if (!visitor?.isAnonymous) throw new DomainError("NOT_SIGNED_IN");
    const actor = { kind: "user" as const, userId: visitor.userId };
    const { next, isNew } = await openPerson(getDeps(), actor, { kind: "sample", persona: body.persona }, () => countNew(request));
    await protectSession();
    return json({ next } satisfies SessionStarted, isNew ? 201 : 200);
  } catch (error) {
    if (error instanceof DomainError && error.code === "NOT_SIGNED_IN") await forgetSession();
    throw error;
  }
});

/**
 * After a new password, with the session that made it. Every other session of this person is over, and every device leaves
 * the list of those that ring. The page then saves its own device again, because only that one still can.
 */
export const PUT = route({ name, signedIn: false, body: AccountRequest }, async ({ request, body }) => {
  const { supabase } = getConfig();
  if (!supabase) throw new DomainError("FORBIDDEN");
  // The page is about one person. It must not sign out another one who came meanwhile.
  const here = await getActor(request).catch(() => null);
  if (here) checkPerson(request, here);
  const opened = await openAccount(supabase, body);
  if (!opened) throw new DomainError("NOT_SIGNED_IN");
  const actor = { kind: "user" as const, userId: opened.visitor.userId };
  checkPerson(request, actor);
  // This device stays signed in whatever happens to the others. The page can send all of it again.
  await adoptSession(supabase, opened);
  await endOthers(actor.userId, opened.visitor.session);
  await removeAllDevices(getDepsFor(opened.jar), actor);
  return empty();
});

/**
 * Needs no session, so that leaving twice, or with an old cookie, works too. A page that is still about the person before
 * does not sign out the one who is here now.
 */
export const DELETE = route({ name, signedIn: false }, async ({ request }) => {
  const here = await getActor(request).catch(() => null);
  if (here) checkPerson(request, here);
  const { supabase } = getConfig();
  if (supabase) {
    // No header by hand here: next to cookies that Next.js sets, it would lose its end and stay.
    await endSession(supabase);
    return empty();
  }
  const response = empty();
  response.headers.append("Set-Cookie", setCookie(request, "maaya_session", null));
  return response;
});
