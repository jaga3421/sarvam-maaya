import { beforeEach, expect, it, vi } from "vitest";
import { subjectOf, webPushSender } from "@/adapters/push/web-push";

const { sendNotification, WebPushError } = vi.hoisted(() => ({
  sendNotification: vi.fn(),
  WebPushError: class extends Error { constructor(readonly statusCode: number) { super("refused"); } },
}));
vi.mock("web-push", () => ({ sendNotification, WebPushError }));
beforeEach(() => void sendNotification.mockReset());

const device = { endpoint: "https://fcm.googleapis.com/fcm/send/a", keys: { p256dh: "p", auth: "a" } };
const message = { title: "Maaya is calling", body: "Tap to answer.", navigate: "https://maaya.test/app/live?call=1", tag: "2f1c0000-0000-4000-8000-000000000000" };
const sender = webPushSender(() => ({ subject: "https://maaya.test", publicKey: "public", privateKey: "private" }));

it("sends the declarative payload, urgent and short-lived", async () => {
  sendNotification.mockResolvedValue({ statusCode: 201 });
  expect(await sender.send(device, message)).toBe(201);
  const [to, payload, options] = sendNotification.mock.calls[0]!;
  expect(to).toEqual(device);
  expect(JSON.parse(payload)).toEqual({ web_push: 8030, notification: { ...message, lang: "en", silent: false } });
  expect(options).toEqual({
    vapidDetails: { subject: "https://maaya.test", publicKey: "public", privateKey: "private" },
    TTL: 120, urgency: "high", topic: "2f1c0000000040008000000000000000", timeout: 8000,
  });
});

it("names our own address, and never one without https", () => {
  expect(["https://maaya.test", "http://localhost:3000"].map(subjectOf)).toEqual(["https://maaya.test", "https://localhost"]);
});

it("makes no sound for a ring that is over, and tells nobody's ticket", async () => {
  sendNotification.mockResolvedValue({ statusCode: 201 });
  await sender.send(device, { ...message, isOver: true, ring: { ticket: "for the app only" } });
  expect(JSON.parse(sendNotification.mock.calls[0]![1])).toEqual({ web_push: 8030, notification: { ...message, lang: "en", silent: true } });
});

it("gives back the status of a refusal, and 0 without an answer", async () => {
  sendNotification.mockRejectedValueOnce(new WebPushError(410)).mockRejectedValueOnce(new Error("Socket timeout"));
  expect(await sender.send(device, message)).toBe(410);
  expect(await sender.send(device, message)).toBe(0);
});

it("never posts to an address outside the list", async () => {
  expect(await sender.send({ ...device, endpoint: "https://example.com/a" }, message)).toBe(0);
  expect(sendNotification).not.toHaveBeenCalled();
});
