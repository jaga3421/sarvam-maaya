import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sarvamDictate } from "@/adapters/sarvam/dictate";

const NOTE = { audio: new Uint8Array([1, 2, 3]), type: "audio/mp4" as const, language: "auto", vocabulary: ["Squat", "reps"], rules: "Return JSON." };
const GOOD = {
  request_id: "r", model: "m", transcript: "secret words", text: "Secret words.", language_code: "en-IN", corrections: [{ heard: "a", wrote: "b", source: "vocabulary" }],
  degraded: null, usage: {}, output: { text: "{}", degraded: null, usage: {} },
};
const answers = (...list: (() => Response | Promise<Response>)[]) => {
  let calls = 0;
  const mock = vi.fn<typeof fetch>(async () => list[Math.min(calls++, list.length - 1)]!());
  vi.stubGlobal("fetch", mock);
  return mock;
};
const refusal = (status: number, code = "x", headers: Record<string, string> = {}) => () =>
  Response.json({ error: { code, message: "secret words" } }, { status, headers });
const listen = () => sarvamDictate("the-key").listen(NOTE);
let log: string[];
beforeEach(() => {
  log = [];
  vi.spyOn(console, "error").mockImplementation((line: string) => void log.push(line));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("sends one form with the recording and only the fields it needs", async () => {
  const mock = answers(() => Response.json(GOOD));
  expect(await listen()).toEqual({
    transcript: "secret words", text: "Secret words.", degraded: null, corrections: [{ heard: "a", wrote: "b" }], output: { text: "{}", degraded: null },
  });
  const [address, init] = mock.mock.calls[0]!;
  expect(address).toBe("https://api.sarvam.ai/v2/dictate");
  expect(init).toMatchObject({ method: "POST", redirect: "error", headers: { "api-subscription-key": "the-key" } });
  const { file, ...fields } = Object.fromEntries(init!.body as FormData);
  expect(fields).toEqual({
    model: "dictate-v1-2026-11-05", language_code: "auto", mode: "codemix", output_rules: "Return JSON.", vocabulary: '[{"word":"Squat"},{"word":"reps"}]',
  });
  expect(file).toMatchObject({ name: "note.m4a", type: "audio/mp4", size: 3 });
});

it.each([
  [400, "UNSUPPORTED_MEDIA", 400], [413, "TOO_LARGE", 413], [403, "UPSTREAM", "key rejected"], [408, "UPSTREAM", 408], [500, "UPSTREAM", 500], [502, "UPSTREAM", 502],
])("status %i gives %s after one try, and the log has no words", async (status, code, logged) => {
  const mock = answers(refusal(status));
  await expect(listen()).rejects.toMatchObject({ code });
  expect(mock).toHaveBeenCalledTimes(1);
  expect(log).toEqual([JSON.stringify({ upstream: "dictate", status: logged })]);
});

it.each([[429, "3600", 2_000], [503, "1", 1_000], [429, "soon", 1_000]])("status %i with Retry-After %s is tried once more after %i ms", async (status, after, wait) => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const mock = answers(refusal(status, "service_overloaded", { "retry-after": after }), () => Response.json(GOOD));
  const heard = listen();
  await vi.advanceTimersByTimeAsync(wait - 1);
  expect(mock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect((await heard).text).toBe("Secret words.");
});

it("gives up after the second try, and does not try an address that is not served", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const busy = answers(refusal(503, "model_overloaded"));
  const failed = expect(listen()).rejects.toMatchObject({ code: "UPSTREAM" });
  await vi.advanceTimersByTimeAsync(5_000);
  await failed;
  expect(busy).toHaveBeenCalledTimes(2);
  const gone = answers(refusal(503, "service_unavailable"));
  await expect(listen()).rejects.toMatchObject({ code: "UPSTREAM" });
  expect(gone).toHaveBeenCalledTimes(1);
});

it.each([
  ["no JSON", () => new Response("<html>secret words")], ["half an answer", () => Response.json({ transcript: "secret words" })],
  ["far too much", () => Response.json({ ...GOOD, text: "x".repeat(200_001) })],
  ["no connection", () => Promise.reject(new TypeError("secret words"))],
])("%s is an error without the words", async (_, answer) => {
  answers(answer);
  await expect(listen()).rejects.toMatchObject({ code: "UPSTREAM", message: "UPSTREAM" });
  expect(log.join()).not.toContain("secret");
});
