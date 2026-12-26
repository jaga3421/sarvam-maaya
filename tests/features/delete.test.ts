import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forgetDeleted } from "@/features/leave";

const kept = new Map<string, string>();
const session = new Map<string, string>();
const storageOf = (map: Map<string, string>) => ({
  get length() { return map.size; }, key: (i: number) => [...map.keys()][i] ?? null, getItem: (key: string) => map.get(key) ?? null,
  setItem: (key: string, value: string) => void map.set(key, value), removeItem: (key: string) => void map.delete(key),
});
const assign = vi.fn();
const unsubscribe = vi.fn(async () => true);
beforeEach(() => {
  kept.clear();
  session.clear();
  vi.clearAllMocks();
  vi.stubGlobal("localStorage", storageOf(kept));
  vi.stubGlobal("sessionStorage", storageOf(session));
  vi.stubGlobal("window", { location: { assign } });
  vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => ({
    getNotifications: async () => [], pushManager: { getSubscription: async () => ({ unsubscribe }) },
  }) } });
});
afterEach(() => vi.unstubAllGlobals());

const LISTS = ["maaya.unsent", "maaya.stopped", "maaya.reports"];
const fill = (...owners: string[]) => LISTS.forEach((key) => kept.set(key, JSON.stringify(owners.map((owner) => ({ owner, area: "knee" })))));

it("leaves nothing of the person on the device, and tells the sign-in page", async () => {
  fill("me");
  for (const [key, value] of [["maaya.person", "me"], ["maaya.seen", "c1"], ["maaya.workout.w1", "{}"], ["maaya.push.owner", "me"], ["other", "x"]] as const) kept.set(key, value);
  session.set("maaya.setup", '{"userId":"u1","draft":{"displayName":"Asha"}}');
  await forgetDeleted("me");
  expect(Object.fromEntries(kept)).toEqual({ other: "x", "maaya.leftovers": "1" });
  expect(session.get("maaya.setup")).toBe("null");
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(assign).toHaveBeenCalledWith("/login?deleted");
});

it("keeps what somebody else left unsent", async () => {
  fill("me", "them");
  kept.set("maaya.person", "me");
  await forgetDeleted("me");
  for (const key of LISTS) expect(JSON.parse(kept.get(key)!), key).toEqual([{ owner: "them", area: "knee" }]);
});

it("touches nothing of somebody who has signed in meanwhile", async () => {
  fill("me", "them");
  const theirs = { "maaya.person": "them", "maaya.seen": "c2", "maaya.workout.w2": "{}", "maaya.push.owner": "them" };
  Object.entries(theirs).forEach(([key, value]) => kept.set(key, value));
  await forgetDeleted("me");
  expect(Object.fromEntries(kept)).toMatchObject(theirs);
  for (const key of LISTS) expect(JSON.parse(kept.get(key)!), key).toEqual([{ owner: "them", area: "knee" }]);
  expect(unsubscribe).not.toHaveBeenCalled();
});

it("gets over a damaged list, and over a browser without storage or push", async () => {
  kept.set("maaya.unsent", "{");
  kept.set("maaya.stopped", '[null, {"owner":"me"}]');
  await forgetDeleted("me");
  expect(kept.has("maaya.unsent")).toBe(false);
  const off = () => { throw new Error("off"); };
  vi.stubGlobal("localStorage", { getItem: off, setItem: off, removeItem: off, key: off, length: 1 });
  vi.stubGlobal("navigator", {});
  assign.mockClear();
  await forgetDeleted("me");
  expect(assign).toHaveBeenCalledOnce();
});
