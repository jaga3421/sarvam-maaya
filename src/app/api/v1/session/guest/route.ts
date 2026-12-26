import type { GuestKept, GuestToken } from "@/contracts/session";
import { DomainError } from "@/domain/errors";
import { guestToken, renewVisitor, supabaseVisitor } from "@/server/auth";
import { getConfig } from "@/server/config";
import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { mayKeep } from "@/services/session";

// A guest who started fresh makes an account and keeps everything: Supabase gives the same person an address and a password.
// Only their own page asks for this, in a tap. Logging in to another account never takes a guest's data along, because on a
// shared phone it may be somebody else's.

const name = "/api/v1/session/guest";

/**
 * Hands a guest's page its own short token, so that the password goes to Supabase and not through here. Never the token of
 * an account, and never the one that renews a session.
 */
export const POST = route({ name, signedIn: true }, async ({ actor }) => {
  const { supabase } = getConfig();
  const visitor = supabase && (await supabaseVisitor(supabase));
  if (!visitor?.isAnonymous || !(await mayKeep(getDeps(), actor))) throw new DomainError("FORBIDDEN");
  const accessToken = await guestToken(supabase!);
  if (!accessToken) throw new DomainError("NOT_SIGNED_IN");
  return json({ accessToken } satisfies GuestToken);
});

/** After that. The session goes on, and says from now on that it belongs to an account. */
export const PUT = route({ name, signedIn: true }, async () => {
  const { supabase } = getConfig();
  if (!supabase) throw new DomainError("FORBIDDEN");
  const visitor = await renewVisitor(supabase);
  if (!visitor) throw new DomainError("NOT_SIGNED_IN");
  return json({ isAccount: !visitor.isAnonymous } satisfies GuestKept);
});
