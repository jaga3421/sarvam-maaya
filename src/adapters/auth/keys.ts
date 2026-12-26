import type { AuthConfig } from "./session";
import { timedFetch } from "./fetch";

/** A public key of the project, as Supabase publishes it. */
export type Key = JsonWebKey & { kid: string; alg: string; kty: string; key_ops: string[] };
interface KeySet { keys: Key[]; readAt: number; askedAt: number; asking: Promise<void> | null }

/** As long as Supabase's own library keeps them. */
const KEEP_MS = 10 * 60_000;
/** Anybody can send a token that names a key nobody knows. All of them together make us ask this often. */
const ASK_AGAIN_MS = 30_000;

const sets = new Map<string, KeySet>();

/** Several requests at once share one question. */
function ask({ url, publishableKey }: AuthConfig, set: KeySet): Promise<void> {
  set.askedAt = Date.now();
  return (set.asking ??= (async () => {
    const reply = await timedFetch(new URL("/auth/v1/.well-known/jwks.json", url), { headers: { apikey: publishableKey } });
    if (!reply.ok) throw new Error(`Supabase did not give its keys (${reply.status})`);
    const { keys } = (await reply.json()) as { keys?: unknown };
    if (!Array.isArray(keys)) throw new Error("Supabase gave unreadable keys");
    set.keys = keys as Key[];
    set.readAt = Date.now();
  })().finally(() => (set.asking = null)));
}

/**
 * The key that a token names, or undefined when the project has none like it. "none" when the project publishes no keys at
 * all, because it still signs with a shared secret. Throws when Supabase cannot be asked now.
 */
export async function keyOf(auth: AuthConfig, kid: unknown): Promise<Key | "none" | undefined> {
  const set = sets.get(auth.url) ?? { keys: [], readAt: -Infinity, askedAt: -Infinity, asking: null };
  sets.set(auth.url, set);
  const find = () => set.keys.find((key) => key.kid === kid);
  if (Date.now() - set.readAt >= KEEP_MS) await ask(auth, set);
  // A new key can be in use before we have it.
  else if (!find() && set.keys.length > 0 && (set.asking || Date.now() - set.askedAt >= ASK_AGAIN_MS)) await ask(auth, set);
  return set.keys.length === 0 ? "none" : find();
}
