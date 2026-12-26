import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import {
  accessTokenOf, type AuthConfig, AUTH_COOKIE, connectVisitor, type CookieStore, dropSession, hideSession, openSession, renewedVisitor, type Tokens, verifiedVisitor, type Visitor,
} from "@/adapters/auth/session";
import { ConfigError, getConfig } from "./config";

// The sign-in of STORE=supabase. With the other stores none of this is used, and session.ts has a cookie of our own.

const isSecure = (): boolean => getConfig().appOrigin.startsWith("https:");

/** The verified person of this request, for routes and pages. */
export async function supabaseVisitor(auth: AuthConfig): Promise<Visitor | null> {
  return verifiedVisitor(connectVisitor(auth, await cookies(), isSecure()), auth);
}

/**
 * Takes over the session that somebody has just got from Supabase with their password. The one that was here before ends,
 * unless it is the same person's. Null when the tokens are no good or belong to a guest.
 */
export async function adoptSession(auth: AuthConfig, tokens: Tokens): Promise<Visitor | null> {
  const opened = await openSession(auth, isSecure(), tokens);
  if (!opened) return null;
  const before = await supabaseVisitor(auth).catch(() => null);
  if (before && before.userId !== opened.visitor.userId) await endSession(auth);
  else await forgetSession();
  const store = await cookies();
  for (const { name, value, options } of opened.cookies) store.set(name, value, options);
  return opened.visitor;
}

/** The short token of a guest's session, never the one that renews it. */
export const guestToken = async (auth: AuthConfig): Promise<string | null> => accessTokenOf(connectVisitor(auth, await cookies(), isSecure()));
export const renewVisitor = async (auth: AuthConfig): Promise<Visitor | null> => renewedVisitor(connectVisitor(auth, await cookies(), isSecure()), auth);

/** Ends the session here and at Supabase. The cookies go even when Supabase does not answer. */
export async function endSession(auth: AuthConfig): Promise<void> {
  const store = await cookies();
  await connectVisitor(auth, store, isSecure()).auth.signOut({ scope: "local" }).catch(() => {});
  await forgetSession();
}

/** Also takes away our own cookie from a time with another store. */
export async function forgetSession(): Promise<void> {
  const store = await cookies();
  dropSession(store, isSecure());
  if (store.has("maaya_session")) store.delete("maaya_session");
}
export const protectSession = async (): Promise<void> => hideSession(await cookies(), isSecure());

/** The public address of the project, for the pages that may talk to it. Null too while a setting is missing: the page tells. */
export function supabaseOrigin(): string | null {
  try {
    const { supabase } = getConfig();
    return supabase && new URL(supabase.url).origin;
  } catch (error) {
    if (error instanceof ConfigError) return null;
    throw error;
  }
}

/**
 * Renews the session before a page is made, because a page cannot set cookies. The page reads the new ones from the
 * request. Gives what the browser must be told. Routes renew it themselves.
 */
export async function renewSession(request: NextRequest): Promise<{ name: string; value: string; options?: object }[]> {
  const isSignedIn = request.cookies.getAll().some(({ name }) => name.startsWith(AUTH_COOKIE));
  if (!isSignedIn || !supabaseOrigin()) return [];
  const changed = new Map<string, { name: string; value: string; options?: object }>();
  const store: CookieStore = {
    getAll: () => request.cookies.getAll(),
    set: (name, value, options) => {
      if (value) request.cookies.set(name, value);
      else request.cookies.delete(name);
      changed.set(name, { name, value, options });
    },
  };
  // When Supabase does not answer, the page finds out too, and says so.
  const auth = getConfig().supabase!;
  await verifiedVisitor(connectVisitor(auth, store, isSecure()), auth).catch(() => null);
  return [...changed.values()];
}
