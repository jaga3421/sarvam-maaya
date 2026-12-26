import { randomUUID } from "node:crypto";
import { talk, type Talk } from "../../scripts/live-talk";
import { VOICE } from "../../playwright.config";
import { fakeSarvam } from "./sarvam";
import { expect, test } from "./test";

// The script for real calls (`pnpm voice:calls`) against our own server, with a made-up voice service that listens.
test.use({ launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] } });
test.describe.configure({ timeout: 90_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

/** Half a second of a loud tone, as a sound file. */
function tone(): string {
  const samples = Int16Array.from({ length: 8_000 }, (_, i) => Math.round(12_000 * Math.sin(i / 6)));
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + samples.byteLength, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(16_000, 24);
  head.writeUInt32LE(32_000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(samples.byteLength, 40);
  return Buffer.concat([head, Buffer.from(samples.buffer)]).toString("base64");
}

/** Whether the page has sent anything louder than silence since that message. */
function isLoud(messages: Record<string, unknown>[]): boolean {
  return messages.some((message) => Object.values(message).some((value) => {
    if (typeof value !== "string" || value.length < 100) return false;
    const bytes = Buffer.from(value, "base64");
    for (let i = 0; i + 1 < bytes.length; i += 2) if (Math.abs(bytes.readInt16LE(i)) > 3_000) return true;
    return false;
  }));
}

const dayOf = (at: Date) => at.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

const CASES: [Talk["expects"], { tool: string; body: (startAt: string) => object }][] = [
  ["one hour later", { tool: "update-workout", body: (startAt) => ({
    action: "move", day: dayOf(new Date(startAt)) === dayOf(new Date()) ? "today" : "tomorrow",
    time: new Date(Date.parse(startAt) + 3_600_000).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }),
  }) }],
  ["knee", { tool: "report-pain", body: () => ({ area: "knee", urgent: "no" }) }],
];

for (const [expects, { tool, body }] of CASES) {
  test(`the script speaks, listens and sees what was saved: ${expects}`, async ({ page }) => {
    test.skip(new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" }) >= "21:50", "an hour later is tomorrow");
    const sarvam = await fakeSarvam(page);
    let isOver = false;
    /** Answers each sentence it hears, and calls the tool after the second one. */
    const coach = async () => {
      for (let turn = 1, from = 0; turn <= 2 && !isOver;) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        if (!isLoud(sarvam.messages.slice(from))) continue;
        await new Promise((resolve) => setTimeout(resolve, 1_000));
        from = sarvam.messages.length;
        if (turn === 2) {
          const { agent_variables: { call_token } } = sarvam.messages[0] as { agent_variables: { call_token: string } };
          const { next } = await (await page.request.get(`${VOICE.origin}/api/v1/home`)).json();
          const reply = await page.request.post(`${VOICE.origin}/api/hooks/voice/${tool}`, {
            data: { call_token, ...body(next.startAt) }, headers: { authorization: `Bearer ${VOICE.hookSecret}` },
          });
          expect(await reply.json()).toMatchObject({ ok: true });
        }
        sarvam.send({ type: "server.event.transcription", role: "bot", content: `Answer ${turn}` });
        turn++;
      }
    };
    const [result] = await Promise.all([
      talk(page, VOICE.origin, "test-invite", {
        language: { code: "ta", mix: true }, expects, sentences: [{ text: "First", sound: tone() }, { text: "Second", sound: tone() }],
      }, 0.3).finally(() => (isOver = true)),
      coach(),
    ]);
    expect(result).toMatchObject({ passed: true, savedAfter: expect.any(Number) });
    expect(result.lines.map(({ who, text }) => `${who}: ${text}`)).toEqual(
      ["coach: Hi Asha, ready?", "test: First", "coach: Answer 1", "test: Second", "coach: Answer 2"]);
    const { call } = await (await page.request.get(`${VOICE.origin}/api/v1/live`)).json();
    expect(call).toBeNull();
  });
}

test("the script says so when the short version took over", async ({ page }) => {
  // Our server has only the fake here, which gives no link.
  const result = await talk(page, VOICE.origin, "test-invite", { language: { code: "en", mix: false }, expects: "knee", sentences: [] });
  test.skip(/another day/.test(result.notLive ?? ""), "The script makes no call this late in the evening.");
  expect(result).toMatchObject({ passed: false, notLive: expect.stringContaining("scripted call took over") });
});
