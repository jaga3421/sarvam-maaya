import { generateKeyPairSync, randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as answer } from "@/app/api/v1/calls/[id]/answer/route";
import { POST as respond } from "@/app/api/v1/calls/[id]/respond/route";
import { POST as ask } from "@/app/api/v1/calls/route";
import { POST as consents } from "@/app/api/v1/consents/route";
import { GET as states, POST as remember } from "@/app/api/v1/devices/route";
import { GET as home } from "@/app/api/v1/home/route";
import { POST as enter } from "@/app/api/v1/session/route";
import { POST as decline } from "@/app/api/hooks/phone/decline/route";
import { callTicket, openCallTicket } from "@/server/call-ticket";
import { seal } from "@/server/cookies";
import { inviteMark } from "@/server/invite";
import { lines, ORIGIN, post, setUpServer } from "./setup";

// The Android app from its address to the end of a ring. Google is made up.

const later: (() => Promise<void>)[] = [];
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => void later.push(work) }));
const { sendNotification } = vi.hoisted(() => ({ sendNotification: vi.fn() }));
vi.mock("web-push", () => ({ sendNotification, WebPushError: class extends Error {} }));

const key = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
const ACCOUNT = Buffer.from(JSON.stringify({ project_id: "made-up", client_email: "push@made-up.test", private_key: key })).toString("base64");

let sent: { token: string; data: Record<string, string> }[];
let status: number;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-26T03:30:00.000Z"), toFake: ["Date"] });
  setUpServer();
  vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "public");
  vi.stubEnv("VAPID_PRIVATE_KEY", "private");
  vi.stubEnv("FCM_SERVICE_ACCOUNT", ACCOUNT);
  later.length = 0;
  sent = [];
  status = 200;
  sendNotification.mockReset().mockResolvedValue({ statusCode: 201 });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.startsWith("https://oauth2.")) return Response.json({ access_token: "pass", expires_in: 3600 });
    sent.push(JSON.parse(String(init.body)).message);
    return Response.json(status === 404 ? { error: "UNREGISTERED" } : {}, { status });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
async function call(handler: Handler, cookie: string, body?: unknown, id = "") {
  const headers = { cookie };
  const response = await handler(body === undefined ? new Request(`${ORIGIN}/api/v1/x`, { headers }) : new Request(post("/api/v1/x", body, headers)), { params: Promise.resolve({ id }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, cookie: response.headers.get("set-cookie") };
}
async function signIn(): Promise<string> {
  const cookie = (await call(enter, `maaya_invite=${seal({ inv: inviteMark() })}`, { persona: "sample_beginner" })).cookie!.split(";")[0]!;
  await call(consents, cookie, { kind: "calls", granted: true });
  return cookie;
}
const work = async () => {
  for (const job of later.splice(0)) await job();
};
const appOf = () => ({ endpoint: `fcm:${randomUUID()}`, platform: "android" });
const browser = (platform: string, endpoint = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`) => ({ endpoint, platform, keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) } });
/** The coach rings now. Returns the call, and the ticket that the app got. */
async function ring(cookie: string): Promise<{ id: string; ticket: string | undefined }> {
  const { id } = (await call(ask, cookie, { kind: "pre_workout", delaySeconds: 0 })).body.call;
  await work();
  return { id, ticket: sent.find(({ data }) => data.kind === "ring")?.data.ticket };
}
const tapDecline = (ticket: string) =>
  decline(new Request(`${ORIGIN}/api/hooks/phone/decline`, { method: "POST", headers: { authorization: `Bearer ${ticket}` } }), { params: Promise.resolve({}) });
const webTags = () => sendNotification.mock.calls.map(([{ endpoint }, payload]) => [endpoint, JSON.parse(payload).notification.silent]);

it("rings the app as a call, and lets it decline without a session", async () => {
  const cookie = await signIn();
  const app = appOf();
  expect((await call(remember, cookie, app)).status).toBe(200);
  expect((await call(states, cookie)).body).toMatchObject({ canRingApp: true, devices: [{ platform: "android" }] });
  const { id, ticket } = await ring(cookie);
  expect(sent).toMatchObject([{ token: app.endpoint.slice(4), data: { kind: "ring", call: id } }]);

  expect((await tapDecline(ticket!)).status).toBe(204);
  expect((await call(home, cookie)).body.activeCall).toBeNull();
  await work();
  expect(sent.at(-1)!.data).toEqual({ kind: "over", call: id });
  // The second tap finds nothing that rings.
  expect((await tapDecline(ticket!)).status).toBe(409);
  expect(JSON.stringify(lines())).not.toContain(ticket);
});

it("refuses a ticket that was changed, is too old, or is missing", async () => {
  const cookie = await signIn();
  await call(remember, cookie, appOf());
  const { id, ticket } = await ring(cookie);
  const [userId, , until, signature] = ticket!.split(".");
  for (const wrong of ["", "x", `${userId}.${randomUUID()}.${until}.${signature}`, `${userId}.${id}.${Number(until) + 1}.${signature}`, `${ticket}.x`]) {
    expect((await tapDecline(wrong)).status).toBe(401);
  }
  vi.setSystemTime(Date.now() + 121_000);
  expect((await tapDecline(ticket!)).status).toBe(401);
  expect(openCallTicket(callTicket("u", "c"))).toEqual({ userId: "u", callId: "c" });
});

it("rings one phone once: the browser of an Android phone waits for the app", async () => {
  const cookie = await signIn();
  const [chrome, laptop] = [browser("android"), browser("desktop")];
  for (const device of [chrome, laptop, appOf()]) await call(remember, cookie, device);
  await ring(cookie);
  expect(sent).toHaveLength(1);
  expect(webTags()).toEqual([[laptop.endpoint, false]]);
});

it("rings the browser when the app is gone, and forgets the app", async () => {
  const cookie = await signIn();
  const chrome = browser("android");
  for (const device of [chrome, appOf()]) await call(remember, cookie, device);
  status = 404;
  await ring(cookie);
  expect(webTags()).toEqual([[chrome.endpoint, false]]);
  expect((await call(states, cookie)).body.devices).toHaveLength(1);
});

it.each([["answered", answer, { mic: "not_asked" }], ["put off", respond, { choice: "later" }]] as const)("ends the ring on every device once it is %s", async (_, handler, body) => {
  const cookie = await signIn();
  const [laptop, iphone] = [browser("desktop"), browser("ios", `https://web.push.apple.com/${randomUUID()}`)];
  for (const device of [laptop, iphone, appOf()]) await call(remember, cookie, device);
  const { id } = await ring(cookie);
  expect((await call(handler, cookie, body, id)).status).toBe(200);
  await work();
  expect(sent.map(({ data }) => data.kind)).toEqual(["ring", "over"]);
  // Not the iPhone: Apple takes an address away after pushes that show nothing new.
  expect(webTags().slice(2)).toEqual([[laptop.endpoint, true]]);
});

it("does not take the address of the app without the settings for it", async () => {
  vi.resetModules();
  vi.stubEnv("FCM_SERVICE_ACCOUNT", "");
  delete (globalThis as { maayaStores?: unknown }).maayaStores;
  const { GET, POST } = await import("@/app/api/v1/devices/route");
  const { POST: start } = await import("@/app/api/v1/session/route");
  const cookie = (await call(start, `maaya_invite=${seal({ inv: inviteMark() })}`, { persona: "sample_beginner" })).cookie!.split(";")[0]!;
  expect((await call(GET, cookie)).body).toMatchObject({ canRingApp: false, devices: [] });
  expect((await call(POST, cookie, appOf())).status).toBe(403);
  expect((await call(POST, cookie, browser("android"))).status).toBe(200);
});
