import { afterEach, expect, it, vi } from "vitest";
import { sarvamTranslate } from "@/adapters/sarvam/translate";

afterEach(() => void vi.restoreAllMocks());

it("sends one text with its language, and gives the translation", async () => {
  const mock = vi.fn<typeof fetch>(async () => Response.json({ request_id: "r", translated_text: "நில்லுங்கள்.", source_language_code: "en-IN" }));
  vi.stubGlobal("fetch", mock);
  expect(await sarvamTranslate("test-key")("Stand up.", "ta")).toBe("நில்லுங்கள்.");
  const [address, options] = mock.mock.calls[0]!;
  expect(address).toBe("https://api.sarvam.ai/translate");
  expect(options!.headers).toMatchObject({ "api-subscription-key": "test-key" });
  expect(JSON.parse(String(options!.body))).toMatchObject({ input: "Stand up.", source_language_code: "en-IN", target_language_code: "ta-IN", model: "sarvam-translate:v1" });
});

it("uses the code that Translate has for Odia, and keeps a reply for everybody", async () => {
  const mock = vi.fn<typeof fetch>(async () => Response.json({ translated_text: "ଠିଆ ହୁଅନ୍ତୁ।" }));
  vi.stubGlobal("fetch", mock);
  await sarvamTranslate("test-key")("Stand up.", "or");
  expect(JSON.parse(String(mock.mock.calls[0]![1]!.body))).toMatchObject({ target_language_code: "od-IN" });
  expect(mock.mock.calls[0]![1]!.cache).toBe("force-cache");
});

it.each([
  ["429", async () => Response.json({ error: { message: "test-key" } }, { status: 429 })],
  ["200", async () => Response.json({ other: "test-key" })],
  ["TypeError", async () => { throw new TypeError("test-key"); }],
])("fails with the reason alone: %s", async (status, answer) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(answer));
  await expect(sarvamTranslate("test-key")("Stand up.", "ta")).rejects.toMatchObject({ code: "UPSTREAM" });
  expect(log.mock.calls.flat().join()).toContain(status);
  expect(log.mock.calls.flat().join()).not.toContain("test-key");
});
