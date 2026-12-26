import { Redis } from "@upstash/redis";

/** The few commands the stores need. */
export interface Kv {
  get(key: string): Promise<string | null>;
  mget(keys: string[]): Promise<(string | null)[]>;
  hget(key: string, field: string): Promise<string | null>;
  set(key: string, value: string, seconds: number): Promise<void>;
  del(keys: string[]): Promise<void>;
  eval(script: string, keys: string[], args: string[]): Promise<unknown>;
}

export function connectKv({ url, token }: { url: string; token: string }): Kv {
  const redis = new Redis({
    url,
    token,
    // Values are JSON strings, and must come back as strings.
    automaticDeserialization: false,
    // One command per request. A lost reply must not make the client save the same change twice.
    enableAutoPipelining: false,
    retry: false,
    signal: () => AbortSignal.timeout(8_000),
    enableTelemetry: false,
  });

  // The client puts the whole command in its errors, and so a person's whole document. Keep only the kind of error.
  const run = async <T>(command: string, work: Promise<T>): Promise<T> => {
    try {
      return await work;
    } catch (error) {
      throw new Error(`Redis ${command} failed (${error instanceof Error ? error.name : "unknown"})`);
    }
  };

  return {
    get: (key) => run("GET", redis.get<string>(key)),
    mget: (keys) => run("MGET", redis.mget<(string | null)[]>(...keys)),
    hget: (key, field) => run("HGET", redis.hget<string>(key, field)),
    set: async (key, value, seconds) => void (await run("SET", redis.set(key, value, { ex: seconds }))),
    del: async (keys) => void (await run("DEL", redis.del(...keys))),
    eval: (script, keys, args) => run("EVAL", redis.eval(script, keys, args)),
  };
}
