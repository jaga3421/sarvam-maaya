import { afterEach, expect, it, vi } from "vitest";
import { sarvamHearing } from "@/adapters/sarvam/hearing";

afterEach(() => void vi.restoreAllMocks());
const sound = new Uint8Array([1, 2]);

it("sends the sound with the words to expect, and gives what was said", async () => {
  const mock = vi.fn<typeof fetch>(async () => Response.json({ request_id: "r", transcript: "Done.", language_code: "en-IN" }));
  vi.stubGlobal("fetch", mock);
  expect(await sarvamHearing("test-key").hear(sound, ["done", "rest more"], "ta-IN")).toBe("Done.");
  const [address, options] = mock.mock.calls[0]!;
  expect([address, options!.redirect]).toEqual(["https://api.sarvam.ai/speech-to-text", "error"]);
  expect(options!.headers).toEqual({ "api-subscription-key": "test-key" });
  const { file, ...form } = Object.fromEntries(options!.body as FormData);
  expect(form).toEqual({ model: "saaras:v4", mode: "transcribe", language_code: "ta-IN", keyterms: '["done","rest more"]' });
  expect(new Uint8Array(await (file as File).arrayBuffer())).toEqual(sound);
});

it.each([
  ["400", "UNSUPPORTED_MEDIA", async () => Response.json({ error: { message: "test-key" } }, { status: 400 })],
  ["429", "UPSTREAM", async () => Response.json({ error: { message: "test-key" } }, { status: 429 })],
  ["200", "UPSTREAM", async () => Response.json({ other: "test-key" })],
  ["TypeError", "UPSTREAM", async () => { throw new TypeError("test-key"); }],
])("fails once, with the reason alone: %s", async (status, code, answer) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const mock = vi.fn<typeof fetch>(answer);
  vi.stubGlobal("fetch", mock);
  await expect(sarvamHearing("test-key").hear(sound, [], "en-IN")).rejects.toMatchObject({ code });
  expect(mock).toHaveBeenCalledTimes(1);
  expect(log.mock.calls.flat().join()).toContain(status);
  expect(log.mock.calls.flat().join()).not.toContain("test-key");
});
