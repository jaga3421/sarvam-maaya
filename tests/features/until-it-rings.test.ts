import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ActiveCall } from "@/contracts/calls";
import { untilItRings } from "@/features/home/until-it-rings";
import { ApiError } from "@/features/request";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const quiet = { call: null, urgentCallId: null } as unknown as ActiveCall;
const ringing = { ...quiet, call: { id: "ringing" } } as unknown as ActiveCall;
const never = () => new Promise<ActiveCall>(() => {});
/** What comes of it within 5 seconds. */
async function after5s(look: () => Promise<ActiveCall>): Promise<unknown> {
  const result = untilItRings(look, "made").catch((error: unknown) => (error instanceof ApiError ? error.code : error));
  await vi.advanceTimersByTimeAsync(5_000);
  return Promise.race([result, Promise.resolve("still waiting")]);
}

it("opens the call that rings", async () => {
  const look = vi.fn(async () => (look.mock.calls.length < 3 ? quiet : ringing));
  expect(await after5s(look)).toBe("ringing");
  expect(look).toHaveBeenCalledTimes(3);
});

it("opens the page anyway when the server answers and nothing rings", async () => {
  expect(await after5s(async () => quiet)).toBe("made");
  let count = 0;
  expect(await after5s(() => (count++ === 0 ? Promise.resolve(quiet) : never()))).toBe("made");
});

it("gives up after 5 seconds on a connection that hangs or fails", async () => {
  expect(await after5s(never)).toBe("TIMEOUT");
  const look = vi.fn(async () => { throw new ApiError(0, "NETWORK", "", true); });
  expect(await after5s(look)).toBe("NETWORK");
  const looks = look.mock.calls.length;
  await vi.advanceTimersByTimeAsync(5_000);
  expect(look).toHaveBeenCalledTimes(looks);
});
