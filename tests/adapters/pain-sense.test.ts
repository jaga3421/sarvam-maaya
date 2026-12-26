import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sarvamPainSense } from "@/adapters/sarvam/pain-sense";

const KEY = "test-key-not-real";
const NOTE = "a secret note";
const reply = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => Response.json(body, { status })));
const ask = () => sarvamPainSense(KEY).signsIn(NOTE);
let log: string[];
beforeEach(() => {
  log = [];
  vi.spyOn(console, "error").mockImplementation((line: string) => void log.push(line));
});
afterEach(() => vi.unstubAllGlobals());

it("sends the note once with both questions, in the body only, and reads both numbers", async () => {
  reply({ model: "sarvam-prism", answers: { pain: { type: "noul", noul: 0.92 }, faint: { type: "noul", noul: 0.1 } }, usage: {} });
  expect(await ask()).toEqual({ pain: 0.92, faint: 0.1 });
  const [address, init] = vi.mocked(fetch).mock.calls[0]!;
  expect(address).toBe("https://api.sarvam.ai/v2/systemone");
  expect(init).toMatchObject({ method: "POST", redirect: "error", headers: { "api-subscription-key": KEY } });
  const body = JSON.parse(init!.body as string);
  expect(body).toMatchObject({ model: "sarvam-prism", state: NOTE, questions: { pain: { type: "noul" } } });
  // Any other key is refused with 422.
  expect(Object.keys(body.questions)).toEqual(["pain", "faint"]);
  for (const question of Object.values(body.questions) as { criteria: object }[]) {
    expect(Object.keys(question).sort()).toEqual(["criteria", "instructions", "type"]);
    expect(Object.keys(question.criteria).sort()).toEqual(["false", "true"]);
  }
});

it.each([
  [{ error: { message: NOTE } }, 422], [{}, 500], [{ answers: {} }, 200], [{ answers: { pain: { noul: 0.1 } } }, 200], [{ answers: { faint: { noul: 0.1 } } }, 200], [{ answers: { pain: { noul: 7 }, faint: { noul: 0 } } }, 200], [{ answers: { pain: { noul: "0.9" }, faint: { noul: 0 } } }, 200],
])("tries once and says only the status for %j", async (body, status) => {
  reply(body, status);
  await expect(ask()).rejects.toMatchObject({ code: "UPSTREAM" });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(log).toEqual([JSON.stringify({ upstream: "pain-sense", status })]);
});

it("gives up in less than 2 seconds", async () => {
  const limit = vi.spyOn(AbortSignal, "timeout");
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new DOMException(NOTE, "TimeoutError"))));
  await expect(ask()).rejects.toMatchObject({ code: "UPSTREAM" });
  expect(limit.mock.calls[0]![0]).toBeLessThan(2_000);
  expect(log.join()).not.toContain("secret");
});
