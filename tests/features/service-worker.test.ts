import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";

// Runs public/sw.js as it is served, with made-up events.
const code = readFileSync("public/sw.js", "utf8");
const ORIGIN = "https://maaya.test";
type Handler = (event: Record<string, unknown>) => void;

let handlers: Record<string, Handler>;
let pages: { url: string; visibilityState?: string; postMessage: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> }[];
const showNotification = vi.fn();
const getNotifications = vi.fn();
const openWindow = vi.fn();
const skipWaiting = vi.fn();
const claim = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  handlers = {};
  pages = [];
  const self = {
    addEventListener: (name: string, handler: Handler) => void (handlers[name] = handler),
    location: { origin: ORIGIN }, registration: { showNotification, getNotifications }, skipWaiting,
    clients: { claim, openWindow, matchAll: async () => pages },
  };
  new Function("self", code)(self);
});

async function fire(name: string, event: Record<string, unknown>) {
  const work: unknown[] = [];
  handlers[name]!({ ...event, waitUntil: (promise: unknown) => work.push(promise) });
  await Promise.all(work);
  return work.length;
}
const open = (path: string) => {
  const page = { url: ORIGIN + path, postMessage: vi.fn(), focus: vi.fn() };
  pages.push(page);
  return page;
};
const CALL = `${ORIGIN}/app/live?call=1`;
const tap = async (url: string | undefined = CALL) => {
  const close = vi.fn();
  await fire("notificationclick", { notification: { close, data: { url } } });
  expect(close).toHaveBeenCalledOnce();
};

it("takes over at once and leaves requests alone", async () => {
  await fire("install", {});
  await fire("activate", {});
  expect([skipWaiting, claim].map((step) => step.mock.calls.length)).toEqual([1, 1]);
  expect(Object.keys(handlers).sort()).toEqual(["activate", "install", "notificationclick", "push"]);
});

it("shows a push until someone reacts, and replaces an older one for the same call", async () => {
  const notification = { title: "Maaya is calling", body: "Tap to answer.", lang: "en", navigate: CALL, tag: "1" };
  expect(await fire("push", { data: { json: () => ({ notification }) } })).toBe(1);
  expect(showNotification).toHaveBeenCalledWith("Maaya is calling", expect.objectContaining({
    body: "Tap to answer.", tag: "1", renotify: true, requireInteraction: true, data: { url: CALL },
  }));
});

it("replaces a ring that is over without a sound, and only closes it when a page is in view", async () => {
  const data = { json: () => ({ notification: { title: "Over", body: "Done.", tag: "1", silent: true, navigate: CALL } }) };
  open("/app/home");
  await fire("push", { data });
  expect(showNotification).toHaveBeenCalledWith("Over", expect.objectContaining({ tag: "1", silent: true, renotify: false, requireInteraction: false }));
  expect(showNotification.mock.calls[0]![1]).not.toHaveProperty("vibrate");   // Chrome refuses both together

  showNotification.mockClear();
  const close = vi.fn();
  getNotifications.mockResolvedValue([{ close }]);
  Object.assign(open("/app/live"), { visibilityState: "visible" });
  await fire("push", { data });
  expect(getNotifications).toHaveBeenCalledWith({ tag: "1" });
  expect([close.mock.calls.length, showNotification.mock.calls.length]).toEqual([1, 0]);
});

it.each([["no data", null], ["text", { json: () => JSON.parse("x") }], ["an empty object", { json: () => ({}) }]])("shows something for a push with %s", async (_, data) => {
  await fire("push", { data });
  expect(showNotification).toHaveBeenCalledWith("Maaya", expect.objectContaining({ body: "Open the app.", data: { url: "/app/home" } }));
  expect(showNotification.mock.calls[0]![1]).not.toHaveProperty("renotify");   // Chrome refuses it without a tag
});

it("opens the call in a page of the app, and prefers the one in a call", async () => {
  const [intro, home, live] = [open("/"), open("/app/home"), open("/app/live?call=0")];
  await tap();
  expect(live.postMessage).toHaveBeenCalledWith({ type: "open", path: "/app/live?call=1" });
  expect(live.focus).toHaveBeenCalledOnce();
  pages.pop();
  await tap();
  expect(home.focus).toHaveBeenCalledOnce();
  expect(intro.postMessage).not.toHaveBeenCalled();
  expect(openWindow).not.toHaveBeenCalled();
});

it("opens a window when only the intro page or the sign-in page is there", async () => {
  open("/");
  open("/login");
  await tap();
  expect(openWindow).toHaveBeenCalledWith(CALL);
});

it("never opens another site", async () => {
  open("/app/home");
  await tap("https://example.com/app/home");
  expect(openWindow).not.toHaveBeenCalled();
  expect(pages[0]!.postMessage).not.toHaveBeenCalled();
});
