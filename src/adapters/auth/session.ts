import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Id } from "@/domain/types";

/** The public half of a project. The browser gets it too, for the sign-in. */
export interface AuthConfig { url: string; publishableKey: string }
/** The cookies of the current request, as Next.js gives them. */
export interface CookieStore {
  getAll(): { name: string; value: string }[];
  set(name: string, value: string, options?: object): unknown;
}
export interface Visitor { userId: Id; /** From "Try with a sample person", without an account anywhere. */ isAnonymous: boolean }

/** Our own name, so that the browser and the server agree on it whatever the project's address is. */
export const AUTH_COOKIE = "maaya_auth";
/** A session can be too long for one cookie, and then has .0, .1 and so on. */
/** What the browser proves with that it started a sign-in with Google. Each is good once. */
const isProof = ({ name }: { name: string }): boolean => name.startsWith(`${AUTH_COOKIE}-`);
const isSessionCookie = ({ name }: { name: string }): boolean => /^maaya_auth(\.\d+)?$/.test(name);

export const timedFetch: typeof fetch = (input, init) => {
  const limit = AbortSignal.timeout(8_000);
  return fetch(input, { ...init, cache: "no-store", signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit });
};

/** A client with the session of this request, and no other. It renews the session when it is about to end. */
export const connectVisitor = ({ url, publishableKey }: AuthConfig, cookies: CookieStore, isSecure: boolean): SupabaseClient =>
  createServerClient(url, publishableKey, {
    global: { fetch: timedFetch },
    cookieOptions: { name: AUTH_COOKIE },
    cookies: {
      getAll: () => cookies.getAll(),
      setAll: (all) => {
        try {
          // Scripts never need it again after the sign-in.
          for (const { name, value, options } of all) cookies.set(name, value, { ...options, httpOnly: true, secure: isSecure });
        } catch {
          // A page may not set cookies. src/proxy.ts has renewed the session before it.
        }
      },
    },
  });

/** Null for somebody without a session, or with one that is over or was changed. Throws when it cannot be checked now. */
export async function verifiedVisitor(client: SupabaseClient): Promise<Visitor | null> {
  // Checks the signature. getSession would believe whatever the cookie says.
  const { data, error } = await client.auth.getClaims();
  if (error && (!error.status || error.status >= 500) && error.name === "AuthRetryableFetchError") throw new Error("The session cannot be checked");
  const claims = data?.claims;
  return typeof claims?.sub === "string" && claims.sub ? { userId: claims.sub, isAnonymous: claims.is_anonymous === true } : null;
}

function remove(cookies: CookieStore, isSecure: boolean, which: (cookie: { name: string }) => boolean): void {
  for (const { name } of cookies.getAll().filter(which)) cookies.set(name, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "lax", secure: isSecure });
}

/** Takes the cookies of the session away, whatever is in them. */
export function dropSession(cookies: CookieStore, isSecure: boolean): void {
  remove(cookies, isSecure, (cookie) => isSessionCookie(cookie) || isProof(cookie));
}

/**
 * Makes a session from the code that Google's sign-in came back with. Null when that does not work. `flowId` tells which
 * proof belongs to it, when more than one sign-in was started.
 */
export async function exchangeCode(client: SupabaseClient, cookies: CookieStore, isSecure: boolean, code: string, flowId: string | null): Promise<Visitor | null> {
  const { error } = await client.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
  if (error) return null;
  // The library leaves some behind.
  remove(cookies, isSecure, isProof);
  return verifiedVisitor(client);
}

/** The browser wrote these cookies itself when it signed in. From here on no script can read them. */
export function hideSession(cookies: CookieStore, isSecure: boolean): void {
  for (const { name, value } of cookies.getAll().filter(isSessionCookie)) {
    if (value) cookies.set(name, value, { path: "/", maxAge: 400 * 24 * 60 * 60, httpOnly: true, sameSite: "lax", secure: isSecure });
  }
}
