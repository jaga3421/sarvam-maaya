import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as active } from "@/app/api/v1/calls/active/route";
import { POST as ask } from "@/app/api/v1/calls/route";
import { POST as consents } from "@/app/api/v1/consents/route";
import { DELETE as forget, GET as states, POST as remember } from "@/app/api/v1/devices/route";
import { GET as home } from "@/app/api/v1/home/route";
import { DELETE as end, POST as enter } from "@/app/api/v1/session/route";
import { POST as log } from "@/app/api/v1/workouts/[id]/log/route";
import { seal } from "@/server/cookies";
import { getStores } from "@/server/container";
import { inviteMark } from "@/server/invite";
import { getActor } from "@/server/session";
import { inToday } from "@/services/daily";
import { lines, ORIGIN, post, setUpServer } from "./setup";

const later: (() => Promise<void>)[] = [];
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => void later.push(work) }));
const { sendNotification } = vi.hoisted(() => ({ sendNotification: vi.fn() }));
vi.mock("web-push", () => ({ sendNotification, WebPushError: class extends Error {} }));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-26T03:30:00.000Z"), toFake: ["Date", "setTimeout"] });
  setUpServer();
  vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "public");
  vi.stubEnv("VAPID_PRIVATE_KEY", "private");
  later.length = 0;
  sendNotification.mockReset().mockResolvedValue({ statusCode: 201 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
async function call(handler: Handler, cookie: string, body?: unknown, { id = "", method = "POST" } = {}) {
  const headers = { cookie };
  const request = body === undefined ? new Request(`${ORIGIN}/api/v1/x`, { headers }) : new Request(post("/api/v1/x", body, headers), { method });
  const response = await handler(request, { params: Promise.resolve({ id }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, cookie: response.headers.get("set-cookie") };
}
async function signIn(): Promise<string> {
  const cookie = (await call(enter, `maaya_invite=${seal({ inv: inviteMark() })}`, { persona: "sample_beginner" })).cookie!.split(";")[0]!;
  await call(consents, cookie, { kind: "calls", granted: true });
  return cookie;
}
const device = () => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) }, platform: "android" });

it("replies at once and rings after the delay", async () => {
  const cookie = await signIn();
  const phone = device();
  expect((await call(remember, cookie, phone)).status).toBe(200);
  const reply = await call(ask, cookie, { kind: "pre_workout", delaySeconds: 20 });
  expect(reply).toMatchObject({ status: 202, body: { call: { state: "scheduled" } } });

  const work = later[0]!();
  await vi.advanceTimersByTimeAsync(19_000);
  expect(sendNotification).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1_000);
  await work;
  expect(sendNotification).toHaveBeenCalledTimes(1);
  expect((await call(active, cookie)).body.call).toMatchObject({ id: reply.body.call.id, state: "ringing" });
  expect((await call(ask, cookie, { kind: "pre_workout", delaySeconds: 0 })).body.error.code).toBe("CALL_BUSY");
  expect(lines()).toContainEqual({ after: "ring", ms: expect.any(Number), rang: true, pushed: 1 });
  expect(JSON.stringify(lines())).not.toContain(phone.endpoint);
  expect(JSON.stringify(lines())).not.toContain(reply.body.call.id);
});

it("lets a person ask for 40 calls a day, counts no refusal, and still rings the planned one", async () => {
  const cookie = await signIn();
  const { userId } = await getActor(new Request(ORIGIN, { headers: { cookie } }));
  const { rate } = getStores();
  for (let i = 0; i < 39; i++) await rate.hit("ring", inToday(userId), 86_400);
  // There is nothing to talk about yet, so this one is refused and does not count.
  expect((await call(ask, cookie, { kind: "post_workout", delaySeconds: 0 })).body.error.code).toBe("NOT_FOUND");
  expect((await call(ask, cookie, { kind: "pre_workout", delaySeconds: 120 })).status).toBe(202);
  const refused = await call(ask, cookie, { kind: "pre_workout", delaySeconds: 0 });
  expect([refused.status, refused.body.error.message]).toEqual([429, "Too many tries. Try again tomorrow."]);
  // The ring, the line of the coach and the ideas.
  expect(later).toHaveLength(3);

  const { id } = (await call(home, cookie)).body.next;
  const { postCallId } = (await call(log, cookie, { entries: [{ exerciseId: "push_up", variant: "knee", sets: [{ reps: 10 }] }], source: "typed" }, { id })).body;
  const work = later[3]!();
  await vi.advanceTimersByTimeAsync(10_000);
  await work;
  expect((await call(active, cookie)).body.call).toMatchObject({ id: postCallId, state: "ringing" });
});

it("rings ten seconds after a confirmed log, once, also when it is sent twice", async () => {
  const cookie = await signIn();
  await call(remember, cookie, device());
  const { id } = (await call(home, cookie)).body.next;
  const body = { entries: [{ exerciseId: "push_up", variant: "knee", sets: [{ reps: 10 }] }], source: "typed" };
  const { postCallId } = (await call(log, cookie, body, { id })).body;
  await call(log, cookie, body, { id });
  const work = later.map((run) => run());
  await vi.advanceTimersByTimeAsync(9_000);
  expect(sendNotification).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1_000);
  await Promise.all(work);
  expect(sendNotification).toHaveBeenCalledTimes(1);
  expect((await call(active, cookie)).body.call.id).toBe(postCallId);
});

it("names a missing key in the log, keeps the device, and the call still rings in the app", async () => {
  vi.resetModules();
  vi.stubEnv("VAPID_PRIVATE_KEY", "");
  const cookie = await signIn();
  await call(remember, cookie, device());
  const fresh = (await import("@/app/api/v1/calls/route")).POST;
  expect((await call(fresh, cookie, { kind: "pre_workout", delaySeconds: 0 })).status).toBe(202);
  const work = later[0]!();
  await vi.advanceTimersByTimeAsync(0);
  await work;
  expect(lines()).toContainEqual(expect.objectContaining({ after: "ring", code: "INTERNAL", cause: "Configuration problem: VAPID_PRIVATE_KEY is missing" }));
  expect((await call(active, cookie)).body.call.state).toBe("ringing");
  expect((await call(home, cookie)).body.pushReady).toBe(true);
});

it("refuses what it must", async () => {
  const cookie = await signIn();
  const code = async (work: ReturnType<typeof call>) => {
    const { status, body } = await work;
    return [status, body?.error?.code];
  };
  for (const [handler, body] of [[ask, { kind: "pre_workout", delaySeconds: 0 }], [active], [remember, device()], [forget, { endpoint: "x" }]] as const) {
    expect(await code(call(handler, "", body))).toEqual([401, "NOT_SIGNED_IN"]);
  }
  for (const body of [{ kind: "pre_workout", delaySeconds: 30 }, { kind: "reminder", delaySeconds: 0 }, { kind: "pre_workout" }]) {
    expect(await code(call(ask, cookie, body))).toEqual([400, "INVALID_INPUT"]);
  }
  expect(await code(call(ask, cookie, { kind: "post_workout", delaySeconds: 0 }))).toEqual([404, "NOT_FOUND"]);
  expect(await code(call(remember, cookie, { ...device(), endpoint: "https://example.com/a" }))).toEqual([400, "INVALID_INPUT"]);
  await call(consents, cookie, { kind: "calls", granted: false });
  expect(await code(call(ask, cookie, { kind: "pre_workout", delaySeconds: 0 }))).toEqual([403, "CONSENT_NEEDED"]);
  expect((await call(forget, cookie, { endpoint: "unknown" }, { method: "DELETE" })).status).toBe(204);
  expect(later).toHaveLength(0);
});

it("does not ring a phone for the person who left it", async () => {
  const first = await signIn();
  const phone = device();
  await call(remember, first, phone);
  const { id } = (await call(ask, first, { kind: "pre_workout", delaySeconds: 20 })).body.call;
  // What leaving does, and then what the page of the next person does.
  await call(forget, first, { endpoint: phone.endpoint }, { method: "DELETE" });
  await call(end, first, {}, { method: "DELETE" });
  const second = await signIn();
  await call(remember, second, phone);

  const work = later[0]!();
  await vi.advanceTimersByTimeAsync(20_000);
  await work;
  expect(sendNotification).not.toHaveBeenCalled();
  expect((await call(active, second)).body.call).toBeNull();
  expect((await call(active, first)).body.call.id).toBe(id);   // the ring itself was not lost

  const { body } = await call(ask, second, { kind: "pre_workout", delaySeconds: 0 });
  const next = later[3]!();   // each call also has the work for its line and its ideas
  await vi.advanceTimersByTimeAsync(0);
  await next;
  expect(sendNotification).toHaveBeenCalledTimes(1);
  expect(JSON.parse(sendNotification.mock.calls[0]![1]).notification.tag).toBe(body.call.id);
});

it("shows how the last push went, without the address", async () => {
  const cookie = await signIn();
  await call(remember, cookie, device());
  const { owner, ...shown } = (await call(states, cookie)).body;
  expect(owner).toMatch(/^[\w-]{43}$/);
  expect(shown).toEqual({ canRingApp: false, devices: [{ platform: "android", failures: 0 }] });
  await call(ask, cookie, { kind: "pre_workout", delaySeconds: 0 });
  const work = later[0]!();
  await vi.advanceTimersByTimeAsync(0);
  await work;
  expect((await call(states, cookie)).body).toEqual({ owner, canRingApp: false,
    devices: [{ platform: "android", lastStatus: 201, lastOkAt: "2026-12-26T03:30:00.000Z", failures: 0 }],
  });
});

it("marks whose devices these are, the same for one person and different for the next", async () => {
  const [one, two] = [await signIn(), await signIn()];
  const { owner } = (await call(states, one)).body;
  expect((await call(remember, one, device())).body.owner).toBe(owner);
  expect((await call(states, one)).body.owner).toBe(owner);
  expect((await call(states, two)).body.owner).not.toBe(owner);
});
