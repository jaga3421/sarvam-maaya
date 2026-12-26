import { memoryRateStore, memoryUsageStore, memoryUserStore } from "@/adapters/memory/stores";
import { dueContract } from "./due.contract";
import { extraContract } from "./extra.contract";
import { storeContract } from "./store.contract";

const makeStores = async () => ({ store: memoryUserStore(), usage: memoryUsageStore(), rate: memoryRateStore() });

storeContract("memory", makeStores);
extraContract("memory", makeStores);
dueContract("memory", async () => memoryUserStore());
