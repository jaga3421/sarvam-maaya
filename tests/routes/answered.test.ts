import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as answer } from "@/app/api/v1/calls/[id]/answer/route";
import { POST as connected } from "@/app/api/v1/calls/[id]/connected/route";
import { POST as finish } from "@/app/api/v1/calls/[id]/finish/route";
import { POST as respond } from "@/app/api/v1/calls/[id]/respond/route";
import { GET as status } from "@/app/api/v1/calls/[id]/route";
import { POST as speech } from "@/app/api/v1/calls/[id]/speech/route";
import { POST as consents } from "@/app/api/v1/consents/route";
import { GET as home } from "@/app/api/v1/home/route";
import { POST as enter } from "@/app/api/v1/session/route";
import { POST as decision } from "@/app/api/v1/workouts/[id]/decision/route";
import type { CallTicket, Line } from "@/contracts/calls";
import { addressMark } from "@/server/address";
import { seal } from "@/server/cookies";
import { inviteMark } from "@/server/invite";
import { getDeps, getStores } from "@/server/container";
import { getActor, ownerOf } from "@/server/session";
import { inToday } from "@/services/daily";
import { createCall, ringNow } from "@/services/ring";
import { lines, ORIGIN, post, setUpServer } from "./setup";

vi.mock("next/server", () => ({ after: () => {} }));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-26T03:30:00.000Z"), toFake: ["Date"] });
  setUpServer();
  vi.stubEnv("SARVAM_FAKE", "1");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
interface Reply { status: number; body: any }

const send = (handler: Handler, cookie: string, id: string, body?: unknown) =>
  handler(body === undefined ? new Request(`${ORIGIN}/api/v1/x`, { headers: { cookie } }) : post("/api/v1/x", body, { cookie }), { params: Promise.resolve({ id }) });
async function call(handler: Handler, cookie: string, id: string, body?: unknown): Promise<Reply> {
  const response = await send(handler, cookie, id, body);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const outcome = ({ status, body }: Reply) => [status, body?.error?.code];
const later = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

async function signIn(): Promise<string> {
  const response = await enter(post("/api/v1/session", { persona: "sample_beginner" }, { cookie: `maaya_invite=${seal({ inv: inviteMark() })}` }), { params: Promise.resolve({}) });
  const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
  expect((await call(consents, cookie, "", { kind: "calls", granted: true })).status).toBe(200);
  return cookie;
}
/** A person whose coach is ringing now. */
async function ringing(): Promise<{ cookie: string; id: string }> {
  const cookie = await signIn();
  const actor = await getActor(new Request(ORIGIN, { headers: { cookie } }));
  const { call: made } = await createCall(getDeps(), actor, { kind: "pre_workout", delaySeconds: 0 });
  expect((await ringNow(getDeps(), actor, made.id)).rang).toBe(true);
  return { cookie, id: made.id };
}
const GRANTED = { mic: "granted" };
async function talking(): Promise<{ cookie: string; id: string; said: Line[] }> {
  const { cookie, id } = await ringing();
  const ticket = (await call(answer, cookie, id, GRANTED)).body as CallTicket & { engine: "scripted" };
  return { cookie, id, said: ticket.script.steps.flatMap((step) => step.say) };
}
const asked = ({ speech: text, lang, sig }: Line) => ({ speech: text, lang, sig });

describe("answer", () => {
  it.each(["granted", "denied", "missing"])("works with a microphone that is %s", async (mic) => {
    const { cookie, id } = await ringing();
    const { status: code, body } = await call(answer, cookie, id, { mic });
    expect([code, body.engine, body.callId, body.maxSeconds, body.kind]).toEqual([200, "scripted", id, 180, "pre_workout"]);
    expect(body.script.steps[0].say[0]).toEqual({ display: expect.stringMatching(/^Hi Asha, \p{Script=Tamil}/u), speech: "Hi Asha, this is Maaya, your AI gym buddy.", lang: "en-IN", sig: expect.stringMatching(/^[\w-]{43}$/) });
    // The two calls start with facts that only the server knows. Nothing but the script leaves it.
    expect(JSON.stringify(body)).not.toMatch(/measurements|injur|weight|userId/);
  });
  it("twice gives the same call, and late or after connecting it is closed", async () => {
    const { cookie, id } = await ringing();
    const one = await call(answer, cookie, id, GRANTED);
    later(10);
    expect((await call(answer, cookie, id, GRANTED)).body).toEqual(one.body);
    expect((await call(connected, cookie, id, {})).status).toBe(204);
    expect((await call(connected, cookie, id, {})).status).toBe(204);
    expect(outcome(await call(answer, cookie, id, GRANTED))).toEqual([409, "CALL_CLOSED"]);
  });
  it("after the ring is over is closed, and the call says it was missed", async () => {
    const { cookie, id } = await ringing();
    later(61);
    expect(outcome(await call(answer, cookie, id, GRANTED))).toEqual([409, "CALL_CLOSED"]);
    expect((await call(status, cookie, id)).body.call.state).toBe("missed");
  });
  it("needs a session, an own call and a good body", async () => {
    const { cookie, id } = await ringing();
    expect(outcome(await call(answer, "", id, GRANTED))).toEqual([401, "NOT_SIGNED_IN"]);
    expect(outcome(await call(answer, await signIn(), id, GRANTED))).toEqual([404, "NOT_FOUND"]);
    expect(outcome(await call(answer, cookie, id, { mic: "maybe" }))).toEqual([400, "INVALID_INPUT"]);
  });
});

describe("later and tomorrow", () => {
  it("later leaves home without a ring", async () => {
    const { cookie, id } = await ringing();
    const { body } = await call(respond, cookie, id, { choice: "later" });
    expect(body).toMatchObject({ when: "today at 9:30 AM", moved: null, home: { activeCall: null } });
    expect(outcome(await call(respond, cookie, id, { choice: "later" }))).toEqual([409, "CALL_CLOSED"]);
    expect(outcome(await call(answer, cookie, id, GRANTED))).toEqual([409, "CALL_CLOSED"]);
  });
  it("tomorrow moves the workout and names the one that made room", async () => {
    const { cookie, id } = await ringing();
    const { body } = await call(respond, cookie, id, { choice: "tomorrow" });
    expect(body).toMatchObject({ when: "tomorrow at 7:00 PM", moved: { shifted: { when: expect.any(String) } }, home: { next: { when: "tomorrow at 7:00 PM" } } });
  });
});

it("a change of day during the call shows on the call", async () => {
  const { cookie, id } = await talking();
  const before = (await call(status, cookie, id)).body;
  expect(before).toMatchObject({ call: { state: "in_call", engine: "scripted", workout: { when: "today at 7:00 PM" } }, workout: { id: before.call.workout.id } });
  await call(decision, cookie, before.workout.id, { action: "move", to: { day: "tomorrow" } });
  expect((await call(status, cookie, id)).body).toMatchObject({ call: { state: "in_call", workout: { when: "tomorrow at 7:00 PM" } }, workout: { when: "tomorrow at 7:00 PM" } });
});

describe("finish", () => {
  const END = { by: "coach", seconds: 40, outcome: { decision: "confirmed", source: "taps" } };
  it("closes the call once", async () => {
    const { cookie, id } = await talking();
    const one = await call(finish, cookie, id, END);
    expect(one).toMatchObject({ status: 200, body: { call: { state: "completed" }, home: { activeCall: null } } });
    expect(await call(finish, cookie, id, { by: "network", seconds: 50 })).toEqual(one);
    expect((await call(home, cookie, "")).body.activeCall).toBeNull();
  });
  it("is refused when it was meant for somebody else", async () => {
    const { cookie, id } = await talking();
    const own = ownerOf(await getActor(new Request(ORIGIN, { headers: { cookie } })));
    const sendFor = async (owner: string) => (await finish(
      post("/api/v1/x", { by: "coach", seconds: 9 }, { cookie, "x-maaya-owner": owner }), { params: Promise.resolve({ id }) })).status;
    expect(await sendFor("somebody-else")).toBe(403);
    expect((await call(status, cookie, id)).body.call.state).toBe("in_call");
    expect(await sendFor(own)).toBe(200);
  });
  it("refuses a call nobody answered, and outcomes that only the server may write", async () => {
    const { cookie, id } = await ringing();
    expect(outcome(await call(finish, cookie, id, END))).toEqual([409, "CALL_CLOSED"]);
    expect(outcome(await call(finish, cookie, id, { ...END, outcome: { source: "hook" } }))).toEqual([400, "INVALID_INPUT"]);
  });
});

describe("speech", () => {
  it("stops for the whole app after 6,000 lines a day, and the words are still there", async () => {
    const { cookie, id, said } = await talking();
    const line = asked(said[0]!);
    const { rate } = getStores();
    for (let i = 0; i < 6_000; i++) await rate.hit("speeches", inToday("app"), 86_400);
    expect(outcome(await call(speech, cookie, id, line))).toEqual([429, "RATE_LIMITED"]);
    for (let i = 0; i < 6_000; i++) await rate.undo("speeches", inToday("app"));
    expect((await send(speech, cookie, id, line)).status).toBe(200);
  });
  it("speaks 100 lines a day for a person, also over many calls, and the call goes on without sound", async () => {
    const { cookie, id, said } = await talking();
    const { userId } = await getActor(new Request(ORIGIN, { headers: { cookie } }));
    const { rate } = getStores();
    for (let i = 0; i < 99; i++) await rate.hit("speech-person", inToday(userId), 86_400);
    const line = asked(said[0]!);
    expect((await send(speech, cookie, id, line)).status).toBe(200);
    const before = await rate.count("speeches", inToday("app"));
    const refused = await call(speech, cookie, id, line);
    expect(outcome(refused)).toEqual([429, "RATE_LIMITED"]);
    expect(refused.body.error).toMatchObject({ message: "Too many tries. Try again tomorrow.", retryable: false });
    // What is refused here does not count for everybody.
    expect(await rate.count("speeches", inToday("app"))).toBe(before);
    expect((await call(finish, cookie, id, { by: "coach", seconds: 9 })).status).toBe(200);

    const other = await talking();
    expect((await send(speech, other.cookie, other.id, asked(other.said[0]!))).status).toBe(200);
  });
  it("speaks 1,500 lines a day for an address, however many people are there", async () => {
    const from = (address: string, { cookie, id, said }: Awaited<ReturnType<typeof talking>>) =>
      speech(post("/api/v1/x", asked(said[0]!), { cookie, "x-real-ip": address }), { params: Promise.resolve({ id }) });
    const [one, two] = [await talking(), await talking()];
    const address = "203.0.113.70";
    const { rate } = getStores();
    const mark = addressMark(new Request(ORIGIN, { headers: { "x-real-ip": address } }));
    for (let i = 0; i < 1_499; i++) await rate.hit("address-speeches", inToday(mark), 86_400);
    expect((await from(address, one)).status).toBe(200);
    expect((await from(address, two)).status).toBe(429);
    expect((await from("203.0.113.71", two)).status).toBe(200);
  });
  it("speaks the lines of the ticket", async () => {
    const { cookie, id, said } = await talking();
    const response = await send(speech, cookie, id, asked(said[0]!));
    expect([response.status, response.headers.get("content-type"), response.headers.get("cache-control")]).toEqual([200, "audio/mpeg", "no-store"]);
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(1000);
  });
  it("refuses every line it did not write", async () => {
    const { cookie, id, said } = await talking();
    const good = asked(said[0]!);
    for (const bad of [{ ...good, speech: "Buy now" }, { ...good, speech: `${good.speech} ` }, { ...good, lang: "ta-IN" }, { ...good, sig: "" }, { ...good, sig: asked(said[1]!).sig }, { ...good, sig: `${good.sig}=` }]) {
      expect(outcome(await call(speech, cookie, id, bad))).toEqual([403, "FORBIDDEN"]);
    }
    expect(outcome(await call(speech, cookie, id, { speech: good.speech, lang: good.lang }))).toEqual([400, "INVALID_INPUT"]);
  });
  it("stops after 20 lines, after the call, and for anyone else", async () => {
    const { cookie, id, said } = await talking();
    const line = asked(said[0]!);
    expect(outcome(await call(speech, await signIn(), id, line))).toEqual([404, "NOT_FOUND"]);
    for (let i = 0; i < 20; i++) expect((await send(speech, cookie, id, line)).status).toBe(200);
    const refused = await call(speech, cookie, id, line);
    expect(outcome(refused)).toEqual([429, "RATE_LIMITED"]);
    expect(refused.body.error.message).toBe("Too many tries. Try again in a few minutes.");
    await call(finish, cookie, id, { by: "user", seconds: 1 });
    expect(outcome(await call(speech, cookie, id, line))).toEqual([409, "CALL_CLOSED"]);
  });
  it("never logs a line, a signature or a name", async () => {
    const { cookie, id, said } = await talking();
    expect((await send(speech, cookie, id, asked(said[0]!))).status).toBe(200);
    const log = JSON.stringify(lines());
    expect(log).toContain("/api/v1/calls/{id}/speech");
    expect(log).not.toContain(said[0]!.sig);
    expect(log).not.toContain("Asha");
  });
});
