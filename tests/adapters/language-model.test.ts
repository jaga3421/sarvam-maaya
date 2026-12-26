import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { sarvamLanguageModel } from "@/adapters/sarvam/language-model";
import type { Effort } from "@/ports/language-model";

const KEY = "test-key-not-real";
const SECRET = "a secret note";
const said = (content: string, reason = "stop") => ({ choices: [{ finish_reason: reason, message: { content } }] });
const reply = (...answers: [body: unknown, status?: number, headers?: Record<string, string>][]) => {
  const mock = vi.fn();
  for (const [body, status = 200, headers = {}] of answers) mock.mockImplementationOnce(async () => Response.json(body, { status, headers }));
  vi.stubGlobal("fetch", mock);
};
const FAST = z.object({ line: z.string(), reps: z.number().nullable() });
const CAREFUL = z.object({ line: z.string(), reps: z.number().nullish().transform((value) => value ?? null) });
const ask = (effort: Effort = "fast", waitMs = 5_000) =>
  sarvamLanguageModel(KEY).ask({ job: "test", rules: "Rules.", input: SECRET, reply: effort === "fast" ? FAST : CAREFUL, effort, waitMs });
let log: string[];
beforeEach(() => {
  log = [];
  vi.spyOn(console, "error").mockImplementation((line: string) => void log.push(line));
});
afterEach(() => vi.unstubAllGlobals());

it("sends the shape for a fast answer, and lets a careful one think", async () => {
  reply([said('{"line":"Hi","reps":null}')], [said('```json\n{"line":"Hi","reps":8}\n```')]);
  expect(await ask()).toEqual({ line: "Hi", reps: null });
  expect(await ask("careful")).toEqual({ line: "Hi", reps: 8 });
  const [[address, init], [, second]] = vi.mocked(fetch).mock.calls as [[string, RequestInit], [string, RequestInit]];
  expect(address).toBe("https://api.sarvam.ai/v2/chat/completions");
  expect(init).toMatchObject({ method: "POST", redirect: "error", headers: { "api-subscription-key": KEY } });
  const [fast, careful] = [init, second].map(({ body }) => JSON.parse(body as string));
  expect(fast).toMatchObject({
    model: "sarvam-105b", temperature: 0, messages: [{ role: "system", content: "Rules." }, { role: "user", content: SECRET }],
    response_format: { type: "json_schema", json_schema: { strict: true, schema: { type: "object", required: ["line", "reps"], additionalProperties: false } } },
  });
  expect(careful.response_format).toBeUndefined();
  expect(careful.max_tokens).toBeGreaterThanOrEqual(8_000);
});

it.each([429, 503])("tries once more after %i", async (status) => {
  reply([{}, status, { "retry-after": "0.01" }], [said('{"line":"Hi","reps":1}')]);
  expect(await ask()).toEqual({ line: "Hi", reps: 1 });
  reply([{}, status, { "retry-after": "0.01" }], [{}, status]);
  await expect(ask()).rejects.toMatchObject({ code: "UPSTREAM" });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("does not wait for a second try that would come too late", async () => {
  reply([{}, 429, { "retry-after": "60" }]);
  await expect(ask("fast", 1_000)).rejects.toMatchObject({ code: "UPSTREAM" });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each([
  [{ error: { message: SECRET } }, 400, 400], [{}, 500, 500], [{ choices: [] }, 200, "unreadable reply"], [said(SECRET), 200, "wrong shape"],
  [said('{"line":5,"reps":null}'), 200, "wrong shape"], [said('{"line":"a sec', "length"), 200, "cut off"],
])("says only what went wrong for %j", async (body, status, told) => {
  reply([body, status]);
  await expect(ask()).rejects.toMatchObject({ code: "UPSTREAM" });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(log).toEqual([JSON.stringify({ upstream: "language-model", job: "test", status: told })]);
});

it("keeps to the time it was given", async () => {
  const limit = vi.spyOn(AbortSignal, "timeout");
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new DOMException(SECRET, "TimeoutError"))));
  await expect(ask("fast", 1_234)).rejects.toMatchObject({ code: "UPSTREAM" });
  expect(limit).toHaveBeenCalledWith(1_234);
  expect(log.join()).not.toContain("secret");
});
