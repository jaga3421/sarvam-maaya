import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeHearing, fakeLanguageModel } from "@/adapters/sarvam/fake";
import { POST as hear } from "@/app/api/v1/forms/hear/route";
import { POST as read } from "@/app/api/v1/forms/read/route";
import { POST as enter } from "@/app/api/v1/session/route";
import { pieceBytes, toWav } from "@/domain/commands";
import { seal } from "@/server/cookies";
import { inviteMark } from "@/server/invite";
import { lines, ORIGIN, post, setUpServer } from "./setup";

beforeEach(setUpServer);
afterEach(() => void vi.restoreAllMocks());
const context = { params: Promise.resolve({}) };
const signIn = async (persona = "sample_beginner") =>
  (await enter(post("/api/v1/session", { persona }, { cookie: `maaya_invite=${seal({ inv: inviteMark() })}` }), context)).headers.get("set-cookie")!.split(";")[0]!;
const PIECE = toWav(new Float32Array(16_000 * 5));
const say = (cookie: string, lang: string | null = "ta", body: Uint8Array<ArrayBuffer> = PIECE) =>
  hear(new Request(`${ORIGIN}/api/v1/forms/hear${lang === null ? "" : `?lang=${lang}`}`, { method: "POST", headers: { origin: ORIGIN, "content-type": "audio/wav", cookie }, body }), context);
const ask = (cookie: string, changes: Record<string, unknown> = {}) =>
  read(post("/api/v1/forms/read", { page: "about", words: "I am Asha from Zanzibar", timeZone: "Asia/Kolkata", ...changes }, { cookie }), context);

it("hears and reads for a new person, and logs none of it", async () => {
  const cookie = await signIn("fresh_start");
  vi.spyOn(fakeHearing, "hear").mockResolvedValueOnce("I am Asha from Zanzibar");
  vi.spyOn(fakeLanguageModel, "ask").mockResolvedValueOnce({ name: "Asha", born_day: null, born_month: null, born_year: null, place: "Zanzibar" });
  expect(await (await say(cookie)).json()).toEqual({ words: "I am Asha from Zanzibar" });
  expect(await (await ask(cookie)).json()).toEqual({ fields: { displayName: "Asha", place: "Zanzibar" }, isUrgent: false });
  expect(JSON.stringify(lines())).not.toMatch(/asha|zanzibar/i);
});

it("refuses strangers, unknown languages, long sound and requests of another shape", async () => {
  const cookie = await signIn();
  expect([(await say("")).status, (await ask("")).status]).toEqual([401, 401]);
  for (const lang of [null, "", "fr", "toString"]) expect((await say(cookie, lang)).status).toBe(400);
  expect((await say(cookie, "ta", new Uint8Array(pieceBytes(12) + 1))).status).toBe(413);
  expect((await say(cookie, "ta", new Uint8Array(500))).status).toBe(415);
  for (const changes of [{ words: " " }, { words: "x".repeat(601) }, { page: "other" }, { timeZone: "Mars/Base" }, { extra: 1 }]) expect((await ask(cookie, changes)).status).toBe(400);
  expect((await ask(cookie)).status).toBe(502);
});

it("stops one person after 120 pages a day, but never the advice", async () => {
  const cookie = await signIn();
  vi.spyOn(fakeLanguageModel, "ask").mockResolvedValue({ name: null, born_day: null, born_month: null, born_year: null, place: null });
  for (let i = 0; i < 120; i++) expect((await ask(cookie)).status).toBe(200);
  expect((await ask(cookie)).status).toBe(429);
  expect(await (await ask(cookie, { words: "my chest hurts" })).json()).toEqual({ fields: {}, isUrgent: true });
});
