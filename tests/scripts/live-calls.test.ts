import { beforeEach, expect, it, vi } from "vitest";
import { CALLS, main, readAddress } from "../../scripts/live-calls";
import type { TalkResult } from "../../scripts/live-talk";

const ENV = { SARVAM_API_KEY: "test-key-not-real", INVITE_CODE: "test-local-code", VOICE_CALLS_INVITE: "test-online-code" };
const ADDRESS = "https://maaya.example.com/app/home";
const GOOD: TalkResult = { lines: [{ at: 1.2, who: "coach", text: "Hi Asha" }], passed: true, savedAfter: 2.5 };
const speak = vi.fn<typeof fetch>();
const browser = vi.fn<(...given: unknown[]) => Promise<TalkResult>>();

beforeEach(() => {
  speak.mockReset().mockImplementation(async () => Response.json({ audios: [Buffer.from("sound").toString("base64")] }));
  browser.mockReset().mockResolvedValue(GOOD);
  vi.stubGlobal("fetch", speak);
});
async function run(args: string[], env: Record<string, string> = ENV) {
  const lines: string[] = [];
  const code = await main(env, (line) => lines.push(line), args, browser);
  return { code, text: lines.join("\n") };
}

it.each([
  [[]], [["later"]], [["http://maaya.example.com", "later"]], [["https://localhost:3000", "later"]], [["https://127.0.0.1", "later"]], [["https://app.test", "later"]],
  [["https://YOUR_DOMAIN", "later"]], [["https://user:word@maaya.example.com", "later"]], [[ADDRESS]], [[ADDRESS, "all"]], [[ADDRESS, "toString"]], [[ADDRESS, "later", "pain"]],
])("makes no request and no call with %j", async (args) => {
  const { code, text } = await run(args);
  expect(code).toBe(1);
  expect(text).toContain("Usage: pnpm voice:calls <address> <call>");
  expect(speak).not.toHaveBeenCalled();
  expect(browser).not.toHaveBeenCalled();
});

it("makes no call without the key, or when a sentence cannot be spoken", async () => {
  expect((await run([ADDRESS, "later"], {})).code).toBe(1);
  expect(speak).not.toHaveBeenCalled();
  speak.mockImplementation(async () => new Response(null, { status: 402 }));
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect((await run([ADDRESS, "later"])).text).toBe("The sentences could not be spoken, so no call was made.");
  expect(browser).not.toHaveBeenCalled();
});

it.each(Object.keys(CALLS))("makes one call for %s, and prints no key and no code", async (name) => {
  const { code, text } = await run([ADDRESS, name]);
  expect(code).toBe(0);
  expect(speak).toHaveBeenCalledTimes(2);
  expect(browser).toHaveBeenCalledExactlyOnceWith("https://maaya.example.com", "test-online-code", {
    language: CALLS[name]!.language, expects: CALLS[name]!.expects,
    sentences: CALLS[name]!.sentences.map(({ text: said }) => ({ text: said, sound: Buffer.from("sound").toString("base64") })),
  });
  expect(text).toContain("1.2 s  coach  Hi Asha");
  expect(text).toContain("saved 2.5 s after");
  expect(text).not.toMatch(/test-(key|local|online)/);
});

it("fails when nothing was saved, and says when the call was not live", async () => {
  browser.mockResolvedValue({ ...GOOD, passed: false, savedAfter: null });
  expect(await run([ADDRESS, "pain"])).toMatchObject({ code: 1, text: expect.stringContaining('FAIL: the app did not get "knee"') });
  browser.mockResolvedValue({ lines: [], passed: false, savedAfter: null, notLive: "Because" });
  expect(await run([ADDRESS, "pain"])).toMatchObject({ code: 1, text: expect.stringContaining("NOT LIVE: Because.") });
  browser.mockRejectedValue(new Error("page.goto failed\n<html>whole page"));
  expect((await run([ADDRESS, "pain"])).text).not.toContain("whole page");
});

it("keeps only the origin of an address", () => {
  expect(readAddress(ADDRESS)).toEqual({ origin: "https://maaya.example.com" });
});
