import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setConsent } from "@/services/profile";
import { startSession } from "@/services/session";
import { fullDoc } from "../contract/sample";
import { lines, ORIGIN, setUpServer } from "./setup";

const SECRET = "test-only-cron-secret-that-is-long-enough-0000";
const { sendNotification } = vi.hoisted(() => ({ sendNotification: vi.fn() }));
const left = vi.hoisted(() => [] as (() => Promise<void>)[]);
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => void left.push(work) }));
vi.mock("web-push", () => ({ sendNotification, WebPushError: class extends Error {} }));

/** The route with these settings, and with stores of its own. */
async function load(ring: "cron" | "after") {
  vi.resetModules();
  delete (globalThis as { maayaStores?: unknown }).maayaStores;
  vi.stubEnv("RING", ring);
  vi.stubEnv("CRON_SECRET", SECRET);
  const { POST } = await import("@/app/api/internal/ring-due/route");
  const { getStores } = await import("@/server/container");
  // As the database sends it: without an origin.
  const ask = (authorization?: string) => POST(new Request(`${ORIGIN}/api/internal/ring-due`, {
    method: "POST", headers: { "content-type": "application/json", ...(authorization && { authorization }) }, body: "{}",
  }), { params: Promise.resolve({}) });
  return { ask, getStores };
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-26T03:30:00.000Z"), toFake: ["Date"] });
  setUpServer();
  left.length = 0;
  vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "public");
  vi.stubEnv("VAPID_PRIVATE_KEY", "private");
  sendNotification.mockReset().mockResolvedValue({ statusCode: 201 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it.each([undefined, "Bearer wrong", `Bearer ${SECRET}x`, `Basic ${SECRET}`, SECRET, "Bearer "])("refuses %s before it looks for anybody", async (header) => {
  const { ask, getStores } = await load("cron");
  const dueUsers = vi.spyOn(getStores().due, "dueUsers");
  const reply = await ask(header);
  expect(reply.status).toBe(401);
  expect(dueUsers).not.toHaveBeenCalled();
});

it("is closed to everybody without the timer setting", async () => {
  const { ask } = await load("after");
  expect((await ask(`Bearer ${SECRET}`)).status).toBe(401);
});

it("answers with numbers only, and logs a failed person without naming them", async () => {
  const { ask, getStores } = await load("cron");
  const { store, due } = getStores();
  const doc = fullDoc();
  await store.create(doc);
  expect(await (await ask(`Bearer ${SECRET}`)).json()).toEqual({ users: 1, rang: 0, pushed: 0, reminded: 0, missed: 1, failed: 0 });

  vi.spyOn(due, "dueUsers").mockResolvedValue([doc.userId]);
  vi.spyOn(store, "update").mockRejectedValue(new Error("broken"));
  const reply = await ask(`Bearer ${SECRET}`);
  expect([reply.status, await reply.json()]).toEqual([200, { users: 1, rang: 0, pushed: 0, reminded: 0, missed: 0, failed: 1 }]);
  expect(lines()).toContainEqual(expect.objectContaining({ route: "/api/internal/ring-due", person: "failed" }));
  expect(JSON.stringify(lines())).not.toContain(doc.userId);
  expect(JSON.stringify(lines())).not.toContain(SECRET);
});

it("has the coach's line and the ideas made beside each ring", async () => {
  const { ask, getStores } = await load("cron");
  const { getDeps } = await import("@/server/container");
  const actor = { kind: "user" as const, userId: (await startSession(getDeps(), "sample_beginner")).userId };
  await setConsent(getDeps(), actor, { kind: "calls", granted: true });
  // The first planned call of this person comes now.
  await getStores().store.update(actor, (doc) => {
    const [first] = doc.calls.filter(({ kind, state }) => kind === "pre_workout" && state === "scheduled");
    return { doc: { ...doc, calls: [{ ...first!, dueAt: "2026-12-26T03:30:00.000Z" }] }, result: null };
  });
  expect(await (await ask(`Bearer ${SECRET}`)).json()).toMatchObject({ rang: 1, failed: 0 });
  for (const work of left) await work();
  expect(lines().flatMap((line) => (line as { after?: string }).after ?? [])).toEqual(["coach-line", "tips"]);
});
