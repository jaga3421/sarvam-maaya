import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeHearing, fakePainSense } from "@/adapters/sarvam/fake";
import { GET as home } from "@/app/api/v1/home/route";
import { POST as enter } from "@/app/api/v1/session/route";
import { POST as command } from "@/app/api/v1/workouts/[id]/command/route";
import { POST as decision } from "@/app/api/v1/workouts/[id]/decision/route";
import { GET as workout } from "@/app/api/v1/workouts/[id]/route";
import type { HomeView } from "@/contracts/calls";
import { PIECE_BYTES } from "@/contracts/commands";
import type { ErrorBody } from "@/contracts/errors";
import { KEYTERMS, toWav } from "@/domain/commands";
import { seal } from "@/server/cookies";
import { inviteMark } from "@/server/invite";
import { getStores } from "@/server/container";
import { inToday } from "@/services/daily";
import { getActor } from "@/server/session";
import { lines, ORIGIN, post, setUpServer } from "./setup";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-26T03:30:00.000Z"), toFake: ["Date"] });
  setUpServer();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const params = (id = "") => ({ params: Promise.resolve({ id }) });
async function person() {
  const response = await enter(post("/api/v1/session", { persona: "sample_beginner" }, { cookie: `maaya_invite=${seal({ inv: inviteMark() })}` }), params());
  const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
  const get = (handler: typeof home, id = "") => handler(new Request(`${ORIGIN}/api/v1/x`, { headers: { cookie } }), params(id));
  const { next } = (await (await get(home)).json()) as HomeView;
  const { userId } = await getActor(new Request(ORIGIN, { headers: { cookie } }));
  return { cookie, userId, id: next!.id, view: async () => (await get(workout, next!.id)).json() as Promise<unknown> };
}
const PIECE = toWav(new Float32Array(8_000).fill(0.1));
const say = (id: string, cookie: string | null, body: Uint8Array<ArrayBuffer> = PIECE) => command(
  new Request(`${ORIGIN}/api/v1/workouts/${id}/command`, { method: "POST", headers: { origin: ORIGIN, "content-type": "audio/wav", "x-real-ip": "203.0.113.1", ...(cookie && { cookie }) }, body }),
  params(id));
const errorOf = async (response: Response) => ((await response.json()) as ErrorBody).error;

it("gives the command alone, listens in the language of the person, and neither saves nor logs the words", async () => {
  const { cookie, id, view } = await person();
  const before = await view();
  const hear = vi.spyOn(fakeHearing, "hear").mockResolvedValueOnce("Done.").mockResolvedValueOnce("My secret plan is done");
  expect(await (await say(id, cookie)).json()).toEqual({ command: "done" });
  expect(await (await say(id, cookie)).json()).toEqual({ command: null });
  expect(hear.mock.calls[0]).toEqual([PIECE, expect.arrayContaining(["முடிஞ்சது", ...KEYTERMS]), "ta-IN"]);
  expect(await view()).toEqual(before);
  expect(JSON.stringify(lines())).not.toMatch(/secret|done/i);
});

it("opens the pain questions for words that only the model that senses pain knows, and counts from a long piece only pain and stop", async () => {
  const { cookie, id } = await person();
  const senses = vi.spyOn(fakePainSense, "signsIn").mockResolvedValue({ pain: 0.95, faint: 0 });
  const long = toWav(new Float32Array(16_000 * 7).fill(0.1));
  const heard = async (words: string, body = PIECE) => {
    vi.spyOn(fakeHearing, "hear").mockResolvedValueOnce(words);
    return ((await (await say(id, cookie, body)).json()) as { command: string | null }).command;
  };
  expect(await heard("My legs are burning")).toBeNull();
  expect(senses).not.toHaveBeenCalled();
  expect(await heard("there was a strange pull behind my thigh", long)).toBe("hurts");
  senses.mockRejectedValue(new Error("down"));
  expect(await heard("there was a strange pull behind my thigh")).toBeNull();
  expect([await heard("done", long), await heard("stop", long), await heard("it hurts", long)]).toEqual([null, "stop", "hurts"]);
});

it("listens in English for somebody who chose it", async () => {
  const { cookie, userId, id } = await person();
  await getStores().store.update({ kind: "user", userId }, (doc) => ({ doc: { ...doc, profile: { ...doc.profile!, language: { code: "en", mix: false } } }, result: null }));
  const hear = vi.spyOn(fakeHearing, "hear").mockResolvedValueOnce("Next.");
  expect(await (await say(id, cookie)).json()).toEqual({ command: "next" });
  expect(hear.mock.calls[0]).toEqual([PIECE, KEYTERMS, "en-IN"]);
});

it("hears nobody outside, no closed workout, and nothing but a short piece", async () => {
  const hear = vi.spyOn(fakeHearing, "hear");
  const [one, two] = [await person(), await person()];
  expect((await errorOf(await say(one.id, null))).code).toBe("NOT_SIGNED_IN");
  expect((await errorOf(await say(one.id, two.cookie))).code).toBe("NOT_FOUND");
  expect((await errorOf(await say(one.id, one.cookie, new Uint8Array(500)))).code).toBe("UNSUPPORTED_MEDIA");
  expect((await errorOf(await say(one.id, one.cookie, new Uint8Array(PIECE_BYTES + 1)))).code).toBe("TOO_LARGE");
  expect((await decision(post("/x", { action: "skip" }, { cookie: one.cookie }), params(one.id))).ok).toBe(true);
  expect((await errorOf(await say(one.id, one.cookie))).code).toBe("WORKOUT_CLOSED");
  expect(hear).not.toHaveBeenCalled();
});

it("stops one person after 200 pieces a day, before the address and the app are counted", async () => {
  const [one, two] = [await person(), await person()];
  const { rate } = getStores();
  for (let i = 0; i < 200; i++) await rate.hit("command", inToday(one.userId), 86_400);
  const hit = vi.spyOn(rate, "hit");
  expect(await errorOf(await say(one.id, one.cookie))).toMatchObject({ code: "RATE_LIMITED", message: expect.stringContaining("tomorrow") });
  expect(hit.mock.calls.map(([name]) => name)).toEqual(["command"]);
  expect((await say(two.id, two.cookie)).status).toBe(200);
  expect(hit.mock.calls.map(([name]) => name).slice(1)).toEqual(["command", "address-commands", "commands"]);
});
