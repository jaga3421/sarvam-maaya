import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Kv } from "@/adapters/kv/client";
import { kvUserStore } from "@/adapters/kv/stores";
import { actorOf, fullDoc } from "../contract/sample";

// What the save script answers is made up here. The script itself is tested by `pnpm test:kv`.

const doc = fullDoc();
const actor = actorOf(doc.userId);

function setUp(replies: number[]) {
  const evalScript = vi.fn(async () => replies.shift());
  const kv: Kv = {
    mget: async () => [],
    get: async () => null,
    hget: async () => JSON.stringify(doc),
    set: async () => {},
    del: async () => {},
    eval: evalScript,
  };
  const change = vi.fn((now: typeof doc) => ({ doc: { ...now }, result: "done" }));
  const done = kvUserStore(kv).update(actor, change).catch((error: unknown) => error);
  return { change, evalScript, done };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("reads and changes again after a clash", async () => {
  const { change, done } = setUp([0, 0, 1]);
  await vi.runAllTimersAsync();
  expect(await done).toBe("done");
  expect(change).toHaveBeenCalledTimes(3);
});

it("gives up with CONFLICT after 5 tries", async () => {
  const { change, evalScript, done } = setUp([0, 0, 0, 0, 0, 1]);
  await vi.runAllTimersAsync();
  expect(await done).toMatchObject({ code: "CONFLICT" });
  expect(change).toHaveBeenCalledTimes(5);
  expect(evalScript).toHaveBeenCalledTimes(5);
});

it("throws NOT_FOUND when the user is erased in between", async () => {
  const { done } = setUp([-1]);
  await vi.runAllTimersAsync();
  expect(await done).toMatchObject({ code: "NOT_FOUND" });
});
