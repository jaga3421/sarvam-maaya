import { afterEach, expect, it, vi } from "vitest";
import { requestFor } from "@/features/request";

const request = requestFor(null);

afterEach(() => vi.unstubAllGlobals());

const useFetch = (answer: (signal: AbortSignal) => Promise<Response>) => {
  const fetch = vi.fn((_: string, init: RequestInit) => answer(init.signal!));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};
const untilStopped = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));

it("stops waiting, says so, and does not try again by itself", async () => {
  const fetch = useFetch(untilStopped);
  await expect(request("GET", "/home", undefined, { limitMs: 20 })).rejects.toMatchObject({
    code: "TIMEOUT", status: 0, retryable: true, message: "This is taking too long. Check your internet and try again.",
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("also stops when the answer begins and never ends", async () => {
  useFetch(async (signal) => ({ ok: true, status: 200, text: () => untilStopped(signal) }) as unknown as Response);
  await expect(request("POST", "/log", {}, { limitMs: 20 })).rejects.toMatchObject({ code: "TIMEOUT" });
});

it("waits 15 seconds unless told otherwise", async () => {
  const limit = vi.spyOn(AbortSignal, "timeout");
  useFetch(async () => Response.json({ fine: true }));
  expect(await request("GET", "/home")).toEqual({ fine: true });
  await request("POST", "/logs/parse", {}, { limitMs: 30_000 });
  expect(limit.mock.calls).toEqual([[15_000], [30_000]]);
  limit.mockRestore();
});

it("reads empty, refused and broken answers", async () => {
  useFetch(async () => new Response(null, { status: 204 }));
  expect(await request("DELETE", "/session")).toBeUndefined();
  useFetch(async () => Response.json({ error: { code: "TIME_PAST", message: "Past.", retryable: false, details: { suggestion: "x" } } }, { status: 422 }));
  await expect(request("POST", "/x", {})).rejects.toMatchObject({ code: "TIME_PAST", status: 422, retryable: false, details: { suggestion: "x" } });
  useFetch(async () => new Response("<html>", { status: 200 }));
  await expect(request("GET", "/x")).rejects.toMatchObject({ code: "INTERNAL", retryable: true });
});

it("tries a read three times when there is no connection, and a write once", async () => {
  const fetch = useFetch(() => Promise.reject(new TypeError("Failed to fetch")));
  await expect(request("GET", "/x")).rejects.toMatchObject({ code: "NETWORK" });
  expect(fetch).toHaveBeenCalledTimes(3);
  await expect(request("POST", "/x", {})).rejects.toMatchObject({ code: "NETWORK" });
  expect(fetch).toHaveBeenCalledTimes(4);
});
