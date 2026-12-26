import { beforeEach, expect, it, vi } from "vitest";
import { actorOf, fullDoc } from "../contract/sample";
import { takeNetworkAttempts } from "../setup/no-network";

const shared = globalThis as { maayaStores?: unknown };

beforeEach(() => {
  delete shared.maayaStores;
  vi.resetModules();
  vi.stubEnv("APP_ORIGIN", "http://localhost:3000");
  vi.stubEnv("SESSION_SECRET", "test-only-session-secret-that-is-long-enough-000");
  vi.stubEnv("INVITE_REQUIRED", "0");
  vi.stubEnv("SARVAM_FAKE", "1");
  vi.stubEnv("STORE", "memory");
  vi.stubEnv("VERCEL", "");
});

const load = () => import("@/server/container");

it("keeps one memory store, even when the module is loaded again", async () => {
  const doc = fullDoc();
  await (await load()).getStores().store.create(doc);
  vi.resetModules();
  expect(await (await load()).getStores().store.read(actorOf(doc.userId))).toStrictEqual(doc);
});

it("refuses the memory store on Vercel", async () => {
  vi.stubEnv("VERCEL", "1");
  const { getStores } = await load();
  expect(getStores).toThrow("STORE must not be memory on Vercel");
});

it("picks Redis without connecting", async () => {
  vi.stubEnv("STORE", "kv");
  vi.stubEnv("KV_REST_API_URL", "https://kv.test");
  vi.stubEnv("KV_REST_API_TOKEN", "test-token");
  const { getStores } = await load();
  // The network is blocked in tests, so reaching for it proves the choice.
  await expect(getStores().usage.totalMinutes()).rejects.toThrow("Redis GET failed");
  expect(takeNetworkAttempts()).toEqual(["fetch"]);
});

it("picks Supabase for people and minutes, and Redis for the counters", async () => {
  vi.stubEnv("STORE", "supabase");
  vi.stubEnv("KV_REST_API_URL", "https://kv.test");
  vi.stubEnv("KV_REST_API_TOKEN", "test-token");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-a");
  vi.stubEnv("SUPABASE_SECRET_KEY", "test-b");
  const { getStores } = await load();
  await expect(getStores().usage.totalMinutes()).rejects.toThrow("Supabase total_minutes failed");
  await expect(getStores().store.read({ kind: "system", userId: "x", reason: "timer" })).rejects.toThrow("Supabase load_user_doc failed");
  await expect(getStores().rate.count("invite", "x")).rejects.toThrow("Redis GET failed");
  // Reading a person is asked twice.
  expect(takeNetworkAttempts()).toEqual(["fetch", "fetch", "fetch", "fetch"]);
});
