import { combineChunks, createServerClient, stringFromBase64URL } from "@supabase/ssr";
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
/** Supabase's name for a session, which stays when it is renewed, and how long one of its tokens is good. */
export interface SessionOf { id: string; seconds: number }
export interface Visitor { userId: Id; /** Started from one of the cards, without an account anywhere. */ isAnonymous: boolean; email: string | null; session: SessionOf }
/** What the browser gets when somebody logs in. */
export interface Tokens { accessToken: string; refreshToken: string }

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
async function readToken(client: SupabaseClient, auth: AuthConfig, token: string, allowExpired = false): Promise<Visitor | null> {
  const head = headOf(token);
  if (!head) return null;
  // For a key that it does not have, the library would ask Supabase twice each time.
  const key = await keyOf(auth, head.kid);
  if (!key || (key !== "none" && key.alg !== head.alg)) return null;
  // Checks the signature. getSession believes whatever the cookie says.
  const { data, error } = await client.auth.getClaims(token, { allowExpired, ...(key !== "none" && { jwks: { keys: [key] } }) });
  if (isNoAnswer(error)) throw new Error("The session cannot be checked");
  const claims = data?.claims;
  if (typeof claims?.sub !== "string" || !claims.sub || typeof claims.session_id !== "string") return null;
  return {
    userId: claims.sub, isAnonymous: claims.is_anonymous === true, email: typeof claims.email === "string" && claims.email ? claims.email : null,
    session: { id: claims.session_id, seconds: claims.exp - claims.iat },
  };
}

/**
 * The session in these cookies, also when its token is over. It is not renewed first: that can fail when another request
 * has just done it, and the session would then have no name.
 */
export async function sessionIn(auth: AuthConfig, cookies: CookieStore, isSecure: boolean): Promise<SessionOf | null> {
  const all = cookies.getAll();
  const text = await combineChunks(AUTH_COOKIE, (name) => all.find((one) => one.name === name)?.value);
  try {
    const { access_token } = JSON.parse(text?.startsWith("base64-") ? stringFromBase64URL(text.slice("base64-".length)) : text ?? "null") as { access_token: string };
    return (await readToken(connectVisitor(auth, cookies, isSecure), auth, access_token, true))?.session ?? null;
  } catch {
    return null;
  }
}

/** Asks Supabase itself, which knows at once when a session is over. Throws when it does not answer. */
export async function askWhetherSignedIn(client: SupabaseClient): Promise<boolean> {
  const { data, error } = await client.auth.getUser();
  if (isNoAnswer(error)) throw new Error("The session cannot be checked");
  return !error && data.user !== null;
}

/** Takes the cookies of the session away, whatever is in them. */
export function dropSession(cookies: CookieStore, isSecure: boolean): void {
  for (const { name } of cookies.getAll().filter(isSessionCookie)) cookies.set(name, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "lax", secure: isSecure });
}

export interface Opened<Before> { visitor: Visitor; /** The cookies of this session, which the browser does not have yet. */ jar: CookieStore; write(cookies: CookieStore): void; before: Before }

/**
 * The session of an account whose owner has just logged in. Nothing is written yet, so a try that fails later leaves the
 * session of this browser alone. Null for tokens that are no good, and for a guest. `lookBefore` looks something up about
 * the person before Supabase is asked whether the session still counts.
 */
export async function openSession<Before>(
  auth: AuthConfig, isSecure: boolean, { accessToken, refreshToken }: Tokens, lookBefore: (userId: Id) => Promise<Before>,
): Promise<Opened<Before> | null> {
  const written = new Map<string, { name: string; value: string; options?: object }>();
  const jar: CookieStore = { getAll: () => [...written.values()], set: (name, value, options) => written.set(name, { name, value, options }) };
  const client = connectVisitor(auth, jar, isSecure);
  // The signature first: anybody can send something here, and only a good token is worth a question to Supabase.
  const visitor = await readToken(client, auth, accessToken);
  if (!visitor || visitor.isAnonymous) return null;
  const before = await lookBefore(visitor.userId);
  const { error } = await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
  if (isNoAnswer(error)) throw new Error("The session cannot be checked");
  return error ? null : { visitor, jar, before, write: (cookies) => written.forEach(({ name, value, options }) => cookies.set(name, value, options)) };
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
