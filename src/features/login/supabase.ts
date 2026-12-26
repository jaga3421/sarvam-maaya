import { ApiError } from "../request";

/** From the server, for invited visitors only. */
export interface SignInWays { url: string; publishableKey: string; cookie: string }

const LIMIT_MS = 15_000;
const failed = (status = 0) =>
  status === 429
    ? new ApiError(429, "RATE_LIMITED", "Too many people started here in the last hour. Try again later.", false)
    : new ApiError(status, "NETWORK", "Sign-in did not finish. Try again.", true);

/** Loaded on the first tap, because it is large and most visits do not need it. */
async function connect({ url, publishableKey, cookie }: SignInWays) {
  const { createBrowserClient } = await import("@supabase/ssr");
  return createBrowserClient(url, publishableKey, {
    isSingleton: false,
    auth: { autoRefreshToken: false, detectSessionInUrl: false },
    cookieOptions: { name: cookie, secure: window.location.protocol === "https:" },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(LIMIT_MS) }) },
  });
}

/**
 * A session without a name or an account. It starts in the browser, because Supabase counts new ones by address, and our
 * server would be one address for everybody.
 */
export async function signInWithoutName(ways: SignInWays): Promise<void> {
  const { error } = await connect(ways).then((client) => client.auth.signInAnonymously(), () => { throw failed(); });
  if (error) throw failed(error.status);
}

/** Leaves for Google. It comes back at /auth/callback. */
export async function goToGoogle(ways: SignInWays): Promise<void> {
  const { error } = await connect(ways).then((client) => client.auth.signInWithOAuth({
    provider: "google",
    // On a shared phone the last person's account must not be taken without asking.
    options: { redirectTo: `${window.location.origin}/auth/callback`, queryParams: { prompt: "select_account" } },
  }), () => { throw failed(); });
  if (error) throw failed(error.status);
}
