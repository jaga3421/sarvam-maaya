import { randomUUID } from "node:crypto";
import { connectKv } from "@/adapters/kv/client";
import { kvRateStore, kvUsageStore, kvUserStore } from "@/adapters/kv/stores";
import { memoryRateStore, memoryUsageStore, memoryUserStore } from "@/adapters/memory/stores";
import { webPushSender } from "@/adapters/push/web-push";
import { buildPersona } from "@/dummy/personas";
import type { RateStore } from "@/ports/rate";
import type { UsageStore, UserStore } from "@/ports/store";
import type { Deps } from "@/services/deps";
import { type Config, ConfigError, getConfig, getPushConfig } from "./config";

export interface Stores {
  store: UserStore;
  usage: UsageStore;
  rate: RateStore;
}

function makeStores(config: Config): Stores {
  if (config.store === "memory") {
    return { store: memoryUserStore(), usage: memoryUsageStore(), rate: memoryRateStore() };
  }
  if (config.kv) {
    const kv = connectKv(config.kv);
    return { store: kvUserStore(kv), usage: kvUsageStore(kv), rate: kvRateStore(kv) };
  }
  throw new ConfigError(["STORE must be memory or kv until handoff 2 adds supabase"]);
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
  push: webPushSender(getPushConfig),
  appOrigin: getConfig().appOrigin,
});
