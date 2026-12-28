import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { connectKv } from "@/adapters/kv/client";
import { kvMarkStore, kvRateStore, kvUsageStore, kvUserStore } from "@/adapters/kv/stores";
import { memoryMarkStore, memoryRateStore, memoryUsageStore, memoryUserStore } from "@/adapters/memory/stores";
import { connectServer, connectSession } from "@/adapters/supabase/client";
import { supabaseDueStore, supabaseUsageStore, supabaseUserStore } from "@/adapters/supabase/stores";
import { eitherSender, fcmSender } from "@/adapters/push/fcm";
import { subjectOf, webPushSender } from "@/adapters/push/web-push";
import { buildPersona } from "@/dummy/personas";
import type { MarkStore } from "@/ports/marks";
import type { RateStore } from "@/ports/rate";
import type { DueStore, UsageStore, UserStore } from "@/ports/store";
import type { CookieStore } from "@/adapters/auth/session";
import type { Deps } from "@/services/deps";
import { callTicket } from "./call-ticket";
import { type Config, ConfigError, getConfig, getFcmConfig, getPushConfig } from "./config";

export interface Stores {
  store: UserStore;
  usage: UsageStore;
  due: DueStore;
  rate: RateStore;
  /** Which sessions are over. Null without Supabase: our own cookie is never renewed, so none can come back late. */
  marks: MarkStore | null;
  /** What a live talk at any time remembers for a few minutes. */
  notes: MarkStore;
}

function makeStores(config: Config): Stores {
  if (config.store === "memory") {
    const store = memoryUserStore();
    return { store, due: store, usage: memoryUsageStore(), rate: memoryRateStore(), marks: null, notes: memoryMarkStore() };
  }
  if (!config.kv) throw new ConfigError(["KV_REST_API_URL is missing"]);
  const kv = connectKv(config.kv);
  const rate = kvRateStore(kv);
  const { supabase } = config;
  if (!supabase) {
    const store = kvUserStore(kv);
    return { store, due: store, usage: kvUsageStore(kv), rate, marks: null, notes: kvMarkStore(kv) };
  }
  // Counters of tries stay in Redis: they change at every request and end by themselves.
  const server = connectServer(supabase);
  const session = async () => connectSession(supabase, await cookies(), config.appOrigin.startsWith("https:"));
  return { store: supabaseUserStore({ server, session }), usage: supabaseUsageStore(server), due: supabaseDueStore(server), rate, marks: kvMarkStore(kv), notes: kvMarkStore(kv) };
}

// Next.js can load this module more than once, so the one instance hangs off globalThis.
const shared = globalThis as typeof globalThis & { maayaStores?: Stores };

export const getStores = (): Stores => (shared.maayaStores ??= makeStores(getConfig()));

/** What every service gets. */
export const getDeps = (): Deps => ({
  store: getStores().store,
  clock: () => new Date().toISOString(),
  ids: () => randomUUID(),
  people: buildPersona,
  push: eitherSender(webPushSender(() => ({ ...getPushConfig(), subject: subjectOf(getConfig().appOrigin) })), fcmSender(getFcmConfig)),
  callTicket,
  appOrigin: getConfig().appOrigin,
  hasTimer: getConfig().ring === "cron",
});

/** The same for somebody whose session is not in the cookies of this request yet. Only reading a person needs their session. */
export function getDepsFor(cookies: CookieStore): Deps {
  const { supabase, appOrigin } = getConfig();
  const deps = getDeps();
  if (!supabase) return deps;
  const own = supabaseUserStore({ server: connectServer(supabase), session: async () => connectSession(supabase, cookies, appOrigin.startsWith("https:")) });
  return { ...deps, store: { ...deps.store, read: own.read, update: own.update } };
}
