import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import {
  accessTokenOf, askWhetherSignedIn, type AuthConfig, AUTH_COOKIE, connectVisitor, type CookieStore, dropSession, hideSession, openSession, renewedVisitor, sessionIn,
  type Tokens, verifiedVisitor, type Visitor,
} from "@/adapters/auth/session";
import { ConfigError, getConfig } from "./config";
import { endOne, isOver, keepAfter, lastChange } from "./ended";

// The sign-in of STORE=supabase. With the other stores none of this is used, and session.ts has a cookie of our own.

const isSecure = (): boolean => getConfig().appOrigin.startsWith("https:");

/** The verified person of this request, for routes and pages. Null too when somebody ended the session: see ended.ts. */
export async function supabaseVisitor(auth: AuthConfig): Promise<Visitor | null> {
  const visitor = await verifiedVisitor(connectVisitor(auth, await cookies(), isSecure()), auth);
  return visitor && !(await isOver(visitor.userId, visitor.session.id)) ? visitor : null;
}

/** For what cannot be taken back. Asks Supabase, so it does not rely on our own marks of ended sessions. */
export async function isStillSignedIn(): Promise<boolean> {
  const { supabase } = getConfig();
  return !supabase || askWhetherSignedIn(connectVisitor(supabase, await cookies(), isSecure()));
}

/** The session that somebody has just got from Supabase with their password. Null when the tokens are no good or a guest's. */
export const openAccount = (auth: AuthConfig, tokens: Tokens) => openSession(auth, isSecure(), tokens, lastChange);

/**
 * Puts an opened session into this browser, as the last step of a log-in: whatever can be refused was asked before. The
 * session that was here ends, unless it is the same person's.
 */
export async function adoptSession(auth: AuthConfig, { visitor, before: change, write }: NonNullable<Awaited<ReturnType<typeof openAccount>>>): Promise<void> {
  if (change !== null) await keepAfter(change, visitor.session);
  const here = await supabaseVisitor(auth).catch(() => null);
  if (here && here.userId !== visitor.userId) await endSession(auth);
  else await forgetSession();
  write(await cookies());
}

/** The short token of a guest's session, never the one that renews it. */
export const guestToken = async (auth: AuthConfig): Promise<string | null> => accessTokenOf(connectVisitor(auth, await cookies(), isSecure()));
export const renewVisitor = async (auth: AuthConfig): Promise<Visitor | null> => renewedVisitor(connectVisitor(auth, await cookies(), isSecure()), auth);

/** Ends the session here, at Supabase and for tokens that are still on their way. The cookies go even when nobody answers. */
export async function endSession(auth: AuthConfig): Promise<void> {
  const store = await cookies();
  const session = await sessionIn(auth, store, isSecure()).catch(() => null);
  await Promise.all([
    session && endOne(session).catch((error: Error) => console.error(JSON.stringify({ sessions: "not marked", cause: error.message }))),
    connectVisitor(auth, store, isSecure()).auth.signOut({ scope: "local" }).catch(() => {}),
  ]);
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
