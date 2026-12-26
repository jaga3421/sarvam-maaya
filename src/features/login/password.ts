import type { AccountRequest, SignInWays } from "@/contracts/session";
import { ApiError } from "../request";

// Email address and password, straight from the browser to Supabase: a password never passes our own server. Plain
// requests, because the library is large and these are five. Used by the sign-in page, so it reaches strangers too: keep
// product words out.

const LIMIT_MS = 15_000;
export const SHORTEST = 8;
/** Supabase takes no more, counted in bytes. */
const LONGEST = 72;

type What = "login" | "signup" | "keep" | "change";
interface Reply { code?: string; access_token?: string; refresh_token?: string; is_anonymous?: boolean; email?: string; weak_password?: { reasons?: string[] } }

const NOT_OPEN = "Accounts are not open yet. Continue as a guest for now.";
const TOO_MANY = "Too many tries. Wait a few minutes, then try again.";
const WEAK = "Choose another password. This one is too easy to guess.";
/** The same words for every reason, so that they do not say whose address has an account. */
const REFUSED: Record<What, string> = {
  login: "This email address and password do not work together. Check both and try again.",
  signup: "We could not make an account with this email address. Check it. If you already have an account, log in instead.",
  keep: "We could not make an account with this email address. Check it, or use another one.",
  change: "That is not your password now. Check it and try again.",
};
const WORDS: Record<string, string> = {
  email_provider_disabled: NOT_OPEN, signup_disabled: NOT_OPEN,
  over_request_rate_limit: TOO_MANY, over_email_send_rate_limit: "We cannot send you a mail now. Try again in an hour.",
  weak_password: WEAK, same_password: "This is your password already. Choose a new one.",
  // Supabase says this only after the right password.
  email_not_confirmed: "Open the link in the mail we sent you. Then log in here.",
  email_address_not_authorized: NOT_OPEN,
};

function problemOf(status: number, { code = "", weak_password }: Reply, what: What): ApiError {
  if (status >= 500) return new ApiError(status, "UPSTREAM", "The sign-in service did not answer. Try again.", true);
  if (code === "weak_password" && weak_password?.reasons?.[0] === "length") return new ApiError(status, "INVALID_INPUT", "Your password is too short. Make it longer.", false);
  return new ApiError(status, "INVALID_INPUT", WORDS[code] ?? (status === 429 ? TOO_MANY : REFUSED[what]), false, { code });
}

async function ask({ url, publishableKey }: SignInWays, method: string, path: string, body: object | undefined, what: What, token?: string): Promise<Reply> {
  let response: Response;
  let reply: Reply;
  try {
    response = await fetch(new URL(`/auth/v1${path}`, url), {
      method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(LIMIT_MS),
      headers: {
        "Content-Type": "application/json", apikey: publishableKey, Authorization: `Bearer ${token ?? publishableKey}`, "X-Supabase-Api-Version": "2024-01-01",
      },
    });
    reply = JSON.parse((await response.text()) || "{}") as Reply;
  } catch {
    throw new ApiError(0, "NETWORK", "We could not connect. Check your internet and try again.", true);
  }
  if (!response.ok) throw problemOf(response.status, reply, what);
  return reply;
}

const tokensOf = ({ access_token, refresh_token }: Reply): AccountRequest | null =>
  access_token && refresh_token ? { accessToken: access_token, refreshToken: refresh_token } : null;

export async function logIn(ways: SignInWays, email: string, password: string, what: What = "login"): Promise<AccountRequest> {
  const tokens = tokensOf(await ask(ways, "POST", "/token?grant_type=password", { email, password }, what));
  if (!tokens) throw problemOf(500, {}, what);
  return tokens;
}

/** Null when Supabase first wants to see that the address is theirs, by a mail. It says the same for an address that has an account. */
export const signUp = async (ways: SignInWays, email: string, password: string): Promise<AccountRequest | null> =>
  tokensOf(await ask(ways, "POST", "/signup", { email, password }, "signup"));

export type Kept = { state: "new" | "mail" } | { state: "earlier"; email: string };

/**
 * Turns the guest of this token into an account. The person stays the same one, with everything they have. "mail" when a
 * mail must be answered first. "earlier" when a try without an answer had worked: its address and its password count, and
 * Supabase changes the address of an account only by mail.
 */
export async function keepGuest(ways: SignInWays, token: string, email: string, password: string): Promise<Kept> {
  const now = await ask(ways, "GET", "/user", undefined, "keep", token);
  if (now.is_anonymous === false) return { state: "earlier", email: now.email ?? "" };
  const { is_anonymous } = await ask(ways, "PUT", "/user", { email, password }, "keep", token);
  return { state: is_anonymous === false ? "new" : "mail" };
}

/**
 * The page has no token of an account, so the password of now opens a session of its own. With the new password Supabase
 * ends every other session, also on other devices, and this one takes the place of the old.
 */
export async function changePassword(ways: SignInWays, email: string, now: string, next: string): Promise<AccountRequest> {
  const tokens = await logIn(ways, email, now, "change");
  try {
    await ask(ways, "PUT", "/user", { password: next, current_password: now }, "change", tokens.accessToken);
  } catch (error) {
    void ask(ways, "POST", "/logout?scope=local", {}, "change", tokens.accessToken).catch(() => {});
    throw error;
  }
  return tokens;
}

/** What is wrong with a new password, or null. Anything else is up to Supabase. */
export function checkNew(password: string): string | null {
  if ([...password].length < SHORTEST) return `Use at least ${SHORTEST} characters.`;
  return new TextEncoder().encode(password).length > LONGEST ? "This password is too long. Use a shorter one." : null;
}
