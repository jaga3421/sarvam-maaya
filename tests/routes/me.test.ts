import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as active } from "@/app/api/v1/calls/active/route";
import { POST as ring } from "@/app/api/v1/calls/route";
import { POST as consents } from "@/app/api/v1/consents/route";
import { GET as devices } from "@/app/api/v1/devices/route";
import { GET as home } from "@/app/api/v1/home/route";
import { GET as live } from "@/app/api/v1/live/route";
import { DELETE as remove } from "@/app/api/v1/me/route";
import { GET as profile } from "@/app/api/v1/profile/route";
import { POST as enter } from "@/app/api/v1/session/route";
import type { Call, UserDoc } from "@/domain/types";
import { seal } from "@/server/cookies";
import { getStores } from "@/server/container";
import { inviteMark } from "@/server/invite";
import { getActor } from "@/server/session";
import { lines, ORIGIN, post, setUpServer } from "./setup";

vi.mock("next/server", () => ({ after: () => {} }));

const NOW = "2026-12-26T03:30:00.000Z";
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  setUpServer();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
async function call(handler: Handler, cookie: string, method: string, body?: unknown, headers = {}) {
  const request = method === "GET" ? new Request(`${ORIGIN}/api/v1/x`, { headers: { cookie } })
    : new Request(post("/api/v1/x", body ?? "", { cookie, ...headers }), { method });
  const response = await handler(request, { params: Promise.resolve({}) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, cookie: response.headers.get("set-cookie") };
}
const signIn = async () => {
  const cookie = (await call(enter, `maaya_invite=${seal({ inv: inviteMark() })}`, "POST", { persona: "sample_beginner" })).cookie!.split(";")[0]!;
  const actor = await getActor(new Request(ORIGIN, { headers: { cookie } }));
  return { cookie, actor, read: () => getStores().store.read(actor) };
};
const change = (actor: Awaited<ReturnType<typeof signIn>>["actor"], edit: (doc: UserDoc) => UserDoc) =>
  getStores().store.update(actor, (doc) => ({ doc: edit(doc), result: null }));
const inCall = (answeredAt: string) => (doc: UserDoc): UserDoc => ({
  ...doc, calls: [...doc.calls, {
    id: "the-call", workoutId: doc.workouts.at(-1)!.id, kind: "pre_workout", dueAt: answeredAt, state: "in_call", attempt: 1, origin: "manual",
    ringingAt: answeredAt, answeredAt, connectedAt: answeredAt, events: [],
  } satisfies Call],
});
const WORD = { confirm: "DELETE" };

it("deletes the person, ends the session, and leaves everybody else alone", async () => {
  const [me, other] = [await signIn(), await signIn()];
  const theirs = await other.read();
  const { store } = getStores();
  await store.linkToken("hash-of-a-token", { userId: me.actor.userId, callId: "a-call" }, 600);

  const reply = await call(remove, me.cookie, "DELETE", WORD);
  expect([reply.status, reply.body]).toEqual([204, null]);
  expect(reply.cookie).toMatch(/^maaya_session=; Path=\/; Max-Age=0; HttpOnly/);
  expect(await me.read()).toBeNull();
  expect(await store.findByToken("hash-of-a-token")).toBeNull();
  expect(await other.read()).toStrictEqual(theirs);
  expect(lines().at(-1)).toEqual({ method: "DELETE", route: "/api/v1/me", status: 204, ms: expect.any(Number), user: me.actor.userId.slice(0, 8) });
});

it("signs the person out on every other device, whose cookie is still good", async () => {
  const { cookie, read } = await signIn();
  await call(remove, cookie, "DELETE", WORD);
  const tries: [Handler, string, unknown?][] = [
    [home, "GET"], [live, "GET"], [profile, "GET"], [devices, "GET"], [active, "GET"],
    [consents, "POST", { kind: "calls", granted: true }], [ring, "POST", { kind: "pre_workout", delaySeconds: 0 }], [remove, "DELETE", WORD],
  ];
  for (const [handler, method, body] of tries) {
    const { status, body: answer } = await call(handler, cookie, method, body);
    expect([status, answer.error.code], JSON.stringify(lines().at(-1))).toEqual([401, "NOT_SIGNED_IN"]);
  }
  expect(await read()).toBeNull();
});

it.each<[string, unknown]>([
  ["nothing", ""], ["no word", {}], ["another word", { confirm: "yes" }], ["small letters", { confirm: "delete" }],
  ["a space after it", { confirm: "DELETE " }], ["something else beside it", { ...WORD, userId: "somebody" }],
])("deletes nothing with %s", async (_, body) => {
  const { cookie, read } = await signIn();
  const before = await read();
  const reply = await call(remove, cookie, "DELETE", body);
  expect([reply.status, reply.body.error.code, reply.cookie]).toEqual([400, "INVALID_INPUT", null]);
  expect(await read()).toStrictEqual(before);
});

it("deletes nothing for another site, for a page of somebody else, or without a session", async () => {
  const { cookie, read } = await signIn();
  expect((await call(remove, cookie, "DELETE", WORD, { origin: "https://other.test" })).status).toBe(403);
  expect((await call(remove, cookie, "DELETE", WORD, { "x-maaya-owner": "somebody-else" })).status).toBe(403);
  expect((await call(remove, "", "DELETE", WORD)).status).toBe(401);
  expect(await read()).not.toBeNull();
});

it("is refused during a call, but not because of one that was cut off", async () => {
  const { cookie, actor, read } = await signIn();
  await change(actor, inCall(NOW));
  const reply = await call(remove, cookie, "DELETE", WORD);
  expect([reply.status, reply.body.error, reply.cookie]).toEqual([409, { code: "CALL_BUSY", message: "You are in a call. End it first.", retryable: false }, null]);
  expect((await read())?.calls.at(-1)?.state).toBe("in_call");

  vi.setSystemTime(new Date("2026-12-26T04:30:00.000Z"));
  expect((await call(remove, cookie, "DELETE", WORD)).status).toBe(204);
  expect(await read()).toBeNull();
});
