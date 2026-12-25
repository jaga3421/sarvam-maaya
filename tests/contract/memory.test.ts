import { memoryRateStore, memoryUsageStore, memoryUserStore } from "@/adapters/memory/stores";
import { extraContract } from "./extra.contract";
import { storeContract } from "./store.contract";

const makeStores = async () => ({ store: memoryUserStore(), usage: memoryUsageStore(), rate: memoryRateStore() });

storeContract("memory", makeStores);
extraContract("memory", makeStores);
