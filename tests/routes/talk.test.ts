import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeLanguageModel } from "@/adapters/sarvam/fake";
import { POST as enter } from "@/app/api/v1/session/route";
import { POST as hear } from "@/app/api/v1/talk/hear/route";
import { POST as talk } from "@/app/api/v1/talk/route";
import { POST as speech } from "@/app/api/v1/talk/speech/route";
import type { TalkHeard, TalkReply } from "@/contracts/talk";
import { seal } from "@/server/cookies";
import { inviteMark } from "@/server/invite";
import { lines, ORIGIN, post, setUpServer } from "./setup";

beforeEach(setUpServer);
afterEach(() => void vi.restoreAllMocks());
const context = { params: Promise.resolve({}) };
const signIn = async (persona = "sample_beginner") =>
  (await enter(post("/api/v1/session", { persona }, { cookie: `maaya_invite=${seal({ inv: inviteMark() })}` }), context)).headers.get("set-cookie")!.split(";")[0]!;
const say = (cookie: string, words: unknown, more = {}) =>
  talk(post("/api/v1/talk", { words, history: [], workoutId: null, log: null, painAsked: false, ...more }, { cookie }), context);
const record = (cookie: string, { type = "audio/webm;codecs=opus", query = "" } = {}) =>
  hear(new Request(`${ORIGIN}/api/v1/talk/hear${query}`, { method: "POST", headers: { origin: ORIGIN, "content-type": type, cookie }, body: new Uint8Array([1, 2]) }), context);

it("answers with 200 when the model is down, and the line can be heard", async () => {
  const cookie = await signIn("skipped_yesterday");
  const response = await say(cookie, "a secret plan");
  expect(response.status).toBe(200);
  const reply = (await response.json()) as TalkReply;
  expect(reply).toMatchObject({ say: "I am a bit slow right now.", isDown: true, propose: null, askPain: null });
  const { speech: words, lang, sig } = reply.line!;
  const sound = await speech(post("/api/v1/talk/speech", { speech: words, lang, sig }, { cookie }), context);
  expect([sound.status, sound.headers.get("content-type")]).toEqual([200, "audio/mpeg"]);
  expect((await speech(post("/api/v1/talk/speech", { speech: "Something else", lang, sig }, { cookie }), context)).status).toBe(403);
  expect(JSON.stringify(lines())).not.toMatch(/secret|slow/);
});

it("never sends words about pain to the model", async () => {
  const ask = vi.spyOn(fakeLanguageModel, "ask");
  expect(await (await say(await signIn(), "my chest hurts")).json()).toMatchObject({ say: "Did something hurt?", askPain: "somewhere" });
  expect(ask).not.toHaveBeenCalled();
});

it("hears a recording, with and without the name of a workout", async () => {
  const cookie = await signIn();
  const heard = (await (await record(cookie)).json()) as TalkHeard;
  expect(heard.words).toContain("Push-ups");
  expect((await record(cookie, { query: `?workout=${heard.workoutId}` })).status).toBe(200);
  expect((await record(cookie, { query: `?workout=${randomUUID()}` })).status).toBe(404);
  expect((await record(cookie, { type: "text/plain" })).status).toBe(415);
  expect(JSON.stringify(lines())).not.toMatch(/push-ups/i);
});

it("refuses strangers and requests of another shape", async () => {
  const cookie = await signIn();
  expect([(await say("", "Hi")).status, (await record("")).status]).toEqual([401, 401]);
  for (const words of ["", "  ", "x".repeat(601), 7]) expect((await say(cookie, words)).status).toBe(400);
  expect((await say(cookie, "Hi", { extra: 1 })).status).toBe(400);
  expect((await say(cookie, "Hi", { workoutId: randomUUID() })).status).toBe(404);
});
