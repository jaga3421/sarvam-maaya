import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Id } from "@/domain/types";
import { timedFetch } from "./fetch";
import { keyOf } from "./keys";

/** The public half of a project. The browser gets it too, for the sign-in. */
export interface AuthConfig { url: string; publishableKey: string }
/** The cookies of the current request, as Next.js gives them. */
export interface CookieStore {
  getAll(): { name: string; value: string }[];
  set(name: string, value: string, options?: object): unknown;
}
export interface Visitor { userId: Id; /** Started from one of the cards, without an account anywhere. */ isAnonymous: boolean; email: string | null }
/** What the browser gets when somebody logs in. */
export interface Tokens { accessToken: string; refreshToken: string }
type Written = { name: string; value: string; options?: object };

/** Our own name, so that the browser and the server agree on it whatever the project's address is. */
export const AUTH_COOKIE = "maaya_auth";
/** A session can be too long for one cookie, and then has .0, .1 and so on. */
const isSessionCookie = ({ name }: { name: string }): boolean => /^maaya_auth(\.\d+)?$/.test(name);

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

const isNoAnswer = (error: { name: string; status?: number } | null): boolean =>
  error?.name === "AuthRetryableFetchError" && (!error.status || error.status >= 500);
/** What a token says about its signature. Null when it is no token. */
function headOf(token: string): { kid?: unknown; alg?: unknown } | null {
  try {
    const head: unknown = JSON.parse(Buffer.from(token.split(".")[0]!, "base64url").toString());
    return head && typeof head === "object" ? head : null;
  } catch {
    return null;
  }
}

/** Null for somebody without a session, or with one that is over or was changed. Throws when it cannot be checked now. */
export async function verifiedVisitor(client: SupabaseClient, auth: AuthConfig): Promise<Visitor | null> {
  const { data: { session }, error: lost } = await client.auth.getSession();
  if (isNoAnswer(lost)) throw new Error("The session cannot be checked");
  return session && readToken(client, auth, session.access_token);
}

/** Whom a token is for. Null when it is over or not from our project. */
async function readToken(client: SupabaseClient, auth: AuthConfig, token: string): Promise<Visitor | null> {
  const head = headOf(token);
  if (!head) return null;
  // For a key that it does not have, the library would ask Supabase twice each time.
  const key = await keyOf(auth, head.kid);
  if (!key || (key !== "none" && key.alg !== head.alg)) return null;
  // Checks the signature. getSession believes whatever the cookie says.
  const { data, error } = await client.auth.getClaims(token, key === "none" ? undefined : { jwks: { keys: [key] } });
  if (isNoAnswer(error)) throw new Error("The session cannot be checked");
  const claims = data?.claims;
  if (typeof claims?.sub !== "string" || !claims.sub) return null;
  return { userId: claims.sub, isAnonymous: claims.is_anonymous === true, email: typeof claims.email === "string" && claims.email ? claims.email : null };
}

/** Takes the cookies of the session away, whatever is in them. */
export function dropSession(cookies: CookieStore, isSecure: boolean): void {
  for (const { name } of cookies.getAll().filter(isSessionCookie)) cookies.set(name, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "lax", secure: isSecure });
}

/**
 * The session of an account whose owner has just logged in, and the cookies for it. Nothing is written yet, so tokens that
 * are no good leave the session of this browser alone. Null for those, and for a guest.
 */
export async function openSession(auth: AuthConfig, isSecure: boolean, { accessToken, refreshToken }: Tokens): Promise<{ visitor: Visitor; cookies: Written[] } | null> {
  const written = new Map<string, Written>();
  const client = connectVisitor(auth, { getAll: () => [], set: (name, value, options) => written.set(name, { name, value, options }) }, isSecure);
  // The signature first: anybody can send something here, and only a good token is worth a question to Supabase.
  const visitor = await readToken(client, auth, accessToken);
  if (!visitor || visitor.isAnonymous) return null;
  const { error } = await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
  if (isNoAnswer(error)) throw new Error("The session cannot be checked");
  return error ? null : { visitor, cookies: [...written.values()] };
}

/** For a guest who has made an account: the old token still says "guest". Null when the session is over. */
export async function renewedVisitor(client: SupabaseClient, auth: AuthConfig): Promise<Visitor | null> {
  const { data: { session }, error } = await client.auth.refreshSession();
  if (isNoAnswer(error)) throw new Error("The session cannot be checked");
  return session && readToken(client, auth, session.access_token);
}

/** The token of this request, for the one step that a guest's browser does at Supabase itself. */
export const accessTokenOf = async (client: SupabaseClient): Promise<string | null> => (await client.auth.getSession()).data.session?.access_token ?? null;

/** The browser wrote these cookies itself when it signed in. From here on no script can read them. */
export function hideSession(cookies: CookieStore, isSecure: boolean): void {
  for (const { name, value } of cookies.getAll().filter(isSessionCookie)) {
    if (value) cookies.set(name, value, { path: "/", maxAge: 400 * 24 * 60 * 60, httpOnly: true, sameSite: "lax", secure: isSecure });
  }
}
