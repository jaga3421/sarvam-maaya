import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { connectKv } from "@/adapters/kv/client";
import { kvRateStore, kvUsageStore, kvUserStore } from "@/adapters/kv/stores";
import { memoryRateStore, memoryUsageStore, memoryUserStore } from "@/adapters/memory/stores";
import { connectServer, connectSession } from "@/adapters/supabase/client";
import { supabaseDueStore, supabaseUsageStore, supabaseUserStore } from "@/adapters/supabase/stores";
import { eitherSender, fcmSender } from "@/adapters/push/fcm";
import { webPushSender } from "@/adapters/push/web-push";
import { buildPersona } from "@/dummy/personas";
import type { RateStore } from "@/ports/rate";
import type { DueStore, UsageStore, UserStore } from "@/ports/store";
import type { Deps } from "@/services/deps";
import { callTicket } from "./call-ticket";
import { type Config, ConfigError, getConfig, getFcmConfig, getPushConfig } from "./config";

export interface Stores {
  store: UserStore;
  usage: UsageStore;
  due: DueStore;
  rate: RateStore;
}

function makeStores(config: Config): Stores {
  if (config.store === "memory") {
    const store = memoryUserStore();
    return { store, due: store, usage: memoryUsageStore(), rate: memoryRateStore() };
  }
  if (!config.kv) throw new ConfigError(["KV_REST_API_URL is missing"]);
  const kv = connectKv(config.kv);
  const rate = kvRateStore(kv);
  const { supabase } = config;
  if (!supabase) {
    const store = kvUserStore(kv);
    return { store, due: store, usage: kvUsageStore(kv), rate };
  }
  // Counters of tries stay in Redis: they change at every request and end by themselves.
  const server = connectServer(supabase);
  const session = async () => connectSession(supabase, await cookies(), config.appOrigin.startsWith("https:"));
  return { store: supabaseUserStore({ server, session }), usage: supabaseUsageStore(server), due: supabaseDueStore(server), rate };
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
  push: eitherSender(webPushSender(getPushConfig), fcmSender(getFcmConfig)),
  callTicket,
  appOrigin: getConfig().appOrigin,
  hasTimer: getConfig().ring === "cron",
});
