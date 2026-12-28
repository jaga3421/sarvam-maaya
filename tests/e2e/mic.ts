import { mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** With `E2E_REAL=1` the app talks to the real Sarvam, and the microphone plays sentences that Bulbul has spoken. */
export const REAL = process.env.E2E_REAL === "1";

const file = join(mkdtempSync(join(tmpdir(), "maaya-mic-")), "mic.wav");
const RATE = 16_000;
const wav = (sound: Buffer) => {
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + sound.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(sound.length, 40);
  return Buffer.concat([head, sound]);
};
if (REAL) writeFileSync(file, wav(Buffer.alloc(RATE * 2)));

/** Chrome reads the file each time that a page opens the microphone. */
export const MIC = [
  "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required",
  ...(REAL ? [`--use-file-for-fake-audio-capture=${file}`] : []),
];

/** Puts a sentence into the microphone, for the next time that it opens. Gives the milliseconds until it is said. */
export async function put(text: string, lang = "en-IN"): Promise<number> {
  if (!REAL) return 1_000;
  const reply = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    headers: { "api-subscription-key": process.env.SARVAM_API_KEY || process.env.sarvam_key || "", "Content-Type": "application/json" },
    body: JSON.stringify({ text, language_code: lang, model: "bulbul:v4-flash", output_audio_codec: "wav", speech_sample_rate: RATE }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!reply.ok) throw new Error(`The sentence could not be spoken: ${reply.status}`);
  const spoken = Buffer.from(((await reply.json()) as { audios: string[] }).audios[0]!, "base64");
  const at = spoken.indexOf("data") + 8;
  if (at < 8) throw new Error("This sound is no WAV file.");
  const [pause, words] = [Buffer.alloc(RATE), spoken.subarray(at)];
  // A long silence after it, because Chrome begins again at the end of the file.
  writeFileSync(`${file}.new`, wav(Buffer.concat([pause, words, Buffer.alloc(RATE * 2 * 40)])));
  renameSync(`${file}.new`, file);
  return Math.round(((pause.length + words.length) / (RATE * 2)) * 1_000);
}
