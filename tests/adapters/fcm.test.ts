import { createVerify, generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { eitherSender, fcmSender } from "@/adapters/push/fcm";
import type { PushMessage } from "@/ports/push";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
let count = 0;
/** A new address each time, because one pass is kept for an account. */
const account = () => ({ projectId: "made-up", clientEmail: `push${count++}@made-up.test`, privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString() });
const device = { endpoint: `fcm:${"a".repeat(30)}`, keys: { p256dh: "", auth: "" } };
const message: PushMessage = {
  title: "Coach is calling", body: "Tap to answer.", navigate: "https://maaya.test/app/live?call=1", tag: "call-1", ring: { ticket: "ticket" },
};

let requests: { url: string; init: RequestInit }[] = [];
let reply: () => Response;
let pass: () => Response;
beforeEach(() => {
  requests = [];
  reply = () => Response.json({ name: "sent" });
  pass = () => Response.json({ access_token: "pass", expires_in: 3600 });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return url.startsWith("https://oauth2.") ? pass() : reply();
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const bodyOf = (index: number) => JSON.parse(String(requests[index]!.init.body));

it("changes a signed claim into a pass, and sends an urgent message with only data", async () => {
  const me = account();
  expect(await fcmSender(() => me).send(device, message)).toBe(200);
  expect(requests.map(({ url }) => url)).toEqual(["https://oauth2.googleapis.com/token", "https://fcm.googleapis.com/v1/projects/made-up/messages:send"]);

  const [head, claim, signature] = (requests[0]!.init.body as URLSearchParams).get("assertion")!.split(".");
  expect(createVerify("RSA-SHA256").update(`${head}.${claim}`).verify(publicKey, signature!, "base64url")).toBe(true);
  expect(JSON.parse(Buffer.from(claim!, "base64url").toString())).toMatchObject({
    iss: me.clientEmail, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token",
  });
  expect(new Headers(requests[1]!.init.headers).get("authorization")).toBe("Bearer pass");
  expect(bodyOf(1)).toEqual({ message: {
    token: "a".repeat(30), data: { kind: "ring", call: "call-1", ticket: "ticket" }, android: { priority: "HIGH", ttl: "30s" },
  } });
});

it("sends a reminder and the end of a ring as ordinary messages", async () => {
  const sender = fcmSender(() => ({ ...account(), clientEmail: "same@made-up.test" }));
  const { ring: _, ...note } = message;
  await sender.send(device, note);
  await sender.send(device, { ...note, isOver: true });
  // One pass serves both.
  expect(requests).toHaveLength(3);
  expect(bodyOf(1).message).toMatchObject({
    data: { kind: "note", title: "Coach is calling", body: "Tap to answer.", path: "/app/live?call=1", tag: "call-1" }, android: { priority: "NORMAL", ttl: "600s" },
  });
  expect(bodyOf(2).message).toMatchObject({ data: { kind: "over", call: "call-1" }, android: { priority: "NORMAL", ttl: "30s" } });
});

it("asks for a new pass when the old one ends or is refused", async () => {
  vi.useFakeTimers({ now: new Date("2026-12-26T03:30:00.000Z"), toFake: ["Date"] });
  const me = account();
  const sender = fcmSender(() => me);
  const passes = () => requests.filter(({ url }) => url.startsWith("https://oauth2.")).length;
  await sender.send(device, message);
  vi.setSystemTime(new Date("2026-12-26T04:26:00.000Z"));
  await sender.send(device, message);
  expect(passes()).toBe(2);
  reply = () => new Response("", { status: 401 });
  expect(await sender.send(device, message)).toBe(401);
  await sender.send(device, message);
  expect(passes()).toBe(3);
});

it("says that the app is gone only when Firebase says so, and 0 for our own trouble", async () => {
  const me = account();
  const sender = fcmSender(() => me);
  pass = () => new Response("", { status: 404 });
  expect(await sender.send(device, message)).toBe(0);
  pass = () => Response.json({ access_token: "pass" });
  reply = () => Response.json({ error: { details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 });
  expect(await sender.send(device, message)).toBe(404);
  reply = () => new Response("no such project", { status: 404 });
  expect(await sender.send(device, message)).toBe(0);
  vi.stubGlobal("fetch", async () => { throw new Error("no connection"); });
  expect(await sender.send(device, message)).toBe(0);
});

it("sends nothing without an account, and each address to its own service", async () => {
  expect(await fcmSender(() => null).send(device, message)).toBe(0);
  expect(await fcmSender(account).send({ ...device, endpoint: "https://fcm.googleapis.com/fcm/send/a" }, message)).toBe(0);
  expect(requests).toEqual([]);
  const either = eitherSender({ send: async () => 201 }, { send: async () => 200 });
  expect(await either.send(device, message)).toBe(200);
  expect(await either.send({ ...device, endpoint: "https://fcm.googleapis.com/fcm/send/a" }, message)).toBe(201);
});
