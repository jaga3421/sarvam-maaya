import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DomainError } from "@/domain/errors";
import type { Id } from "@/domain/types";

/** All that the stores need: our functions in the database. */
export interface Db { call(name: string, args: Record<string, unknown>): Promise<unknown> }
/** With the secret key. It passes every rule of the database, so it never leaves the server. */
export interface ServerDb extends Db { removeUser(userId: Id): Promise<void> }

export interface SupabaseConfig { url: string; publishableKey: string; secretKey: string }
/** The cookies of the current request, as Next.js gives them. */
export interface CookieStore {
  getAll(): { name: string; value: string }[];
  set(name: string, value: string, options?: object): unknown;
}

const REFUSED = ["42501", "PGRST301", "PGRST302", "PGRST303"];   // no right, or a session that is missing, wrong or over

const timedFetch: typeof fetch = (input, init) => {
  const limit = AbortSignal.timeout(8_000);
  return fetch(input, { ...init, cache: "no-store", signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit });
};
const options = { global: { fetch: timedFetch } };

/** Only the name and the code: the message and the details can hold a person's data. */
export class SupabaseError extends Error {
  constructor(name: string, readonly code = "no answer") {
    super(`Supabase ${name} failed (${code})`);
  }
}

/** A call is sent once. A lost reply must not make the client save the same change twice, and it repeats only reads. */
async function callWith(client: SupabaseClient, name: string, args: Record<string, unknown>) {
  const { data, error } = await client.rpc(name, args);
  return { data: data as unknown, code: error && (error.code || "no answer") };
}

export function connectServer({ url, secretKey }: SupabaseConfig): ServerDb {
  const client = createClient(url, secretKey, { ...options, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  return {
    async call(name, args) {
      const { data, code } = await callWith(client, name, args);
      if (code) throw new SupabaseError(name, code);
      return data;
    },
    async removeUser(userId) {
      const { error } = await client.auth.admin.deleteUser(userId);
      if (error && error.status !== 404) throw new SupabaseError("deleteUser", error.code);
    },
  };
}

/** With the rights of the person who is signed in, and no others. */
export function sessionDb(client: SupabaseClient): Db {
  return {
    async call(name, args) {
      const { data, code } = await callWith(client, name, args);
      if (code && REFUSED.includes(code)) throw new DomainError("NOT_SIGNED_IN");
      if (code) throw new SupabaseError(name, code);
      return data;
    },
  };
}

export const connectSession = ({ url, publishableKey }: SupabaseConfig, cookies: CookieStore): Db =>
  sessionDb(createServerClient(url, publishableKey, {
    ...options,
    cookies: {
      getAll: () => cookies.getAll(),
      setAll: (all) => {
        try {
          for (const { name, value, options: how } of all) cookies.set(name, value, how);
        } catch {
          // A page may not set cookies. Then the session is renewed again on the next request.
        }
      },
    },
  }));
