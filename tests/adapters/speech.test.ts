import { afterEach, expect, it, vi } from "vitest";
import { sarvamSpeech } from "@/adapters/sarvam/speech";

const KEY = "test-key-not-real";
const reply = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => Response.json(body, { status })));
const speak = () => sarvamSpeech(KEY).speak({ text: "Hi Asha", lang: "en-IN" });
afterEach(() => vi.unstubAllGlobals());

it("names the model and the voice, and decodes the sound", async () => {
  reply({ request_id: "x", audios: [Buffer.from("sound").toString("base64")] });
  expect(Buffer.from(await speak()).toString()).toBe("sound");
  const [address, init] = vi.mocked(fetch).mock.calls[0]!;
  expect(address).toBe("https://api.sarvam.ai/text-to-speech");
  expect(init!.headers).toMatchObject({ "api-subscription-key": KEY });
  expect(JSON.parse(init!.body as string)).toEqual({
    text: "Hi Asha", language_code: "en-IN", model: "bulbul:v4-flash", speaker: "simran_en_conversation", output_audio_codec: "mp3", enable_preprocessing: true });
});

it("speaks the language that is asked for, with the code of the service for Odia", async () => {
  for (const [lang, code] of [["ta-IN", "ta-IN"], ["or-IN", "od-IN"]] as const) {
    reply({ request_id: "x", audios: [Buffer.from("sound").toString("base64")] });
    await sarvamSpeech(KEY).speak({ text: "x", lang });
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0]![1]!.body as string)).toMatchObject({ language_code: code, speaker: "simran_en_conversation" });
  }
});

it.each([
  [{ error: { message: "secret detail" } }, 402], [{}, 500], [{ audios: [] }, 200], [{ audios: ["not base64!"] }, 200],
])("tries once and says only the status for %j", async (body, status) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  reply(body, status);
  await expect(speak()).rejects.toMatchObject({ code: "UPSTREAM" });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(log.mock.calls).toEqual([[JSON.stringify({ upstream: "speech", status })]]);
});
