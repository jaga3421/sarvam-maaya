import type { DeviceRequest, DeviceSaved } from "@/contracts/devices";
import { request } from "../request";
import { deviceKind } from "./browser";

// Used by the layout, so it reaches strangers too: keep product words out, and do not import ../api.ts.

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const READY_MS = 10_000;

export type Permission = NotificationPermission | "unsupported";

export const permission = (): Permission =>
  KEY && "Notification" in window && "PushManager" in window && "serviceWorker" in navigator ? Notification.permission : "unsupported";

/** Call it first thing in the tap, before anything is awaited. Otherwise an iPhone does not ask. */
export const askPermission = (): Promise<Permission> =>
  permission() === "unsupported" ? Promise.resolve("unsupported") : Notification.requestPermission();

function keyBytes(): Uint8Array<ArrayBuffer> {
  const text = atob(KEY.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(text, (letter) => letter.charCodeAt(0));
}

const hasOurKey = (subscription: PushSubscription): boolean => {
  const theirs = new Uint8Array(subscription.options.applicationServerKey ?? new ArrayBuffer(0));
  const ours = keyBytes();
  return theirs.length === ours.length && ours.every((byte, index) => theirs[index] === byte);
};

const registration = (): Promise<ServiceWorkerRegistration> => Promise.race([
  navigator.serviceWorker.ready,
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error("no service worker")), READY_MS)),
]);

function save(subscription: PushSubscription): Promise<DeviceSaved> {
  const { endpoint, keys } = subscription.toJSON();
  const kind = deviceKind();
  const body = {
    endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth },
    platform: kind === "Android" ? "android" : kind === "desktop" ? "desktop" : "ios",
  } as DeviceRequest;
  return request<DeviceSaved>("POST", "/devices", body, { staysHere: true });
}

/** Subscribes this browser, once notifications are allowed, and saves it. */
export async function subscribe(): Promise<void> {
  const { pushManager } = await registration();
  const old = await pushManager.getSubscription();
  if (old && hasOurKey(old)) return void (await save(old));
  await old?.unsubscribe();
  await save(await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes() }));
}

/** Sends the subscription again if there is one. That repairs one that got lost or changed. */
export async function repair(): Promise<void> {
  if (permission() !== "granted") return;
  if (await (await registration()).pushManager.getSubscription()) await subscribe();
}

const LEAVE_MS = 3_000;

/**
 * Stops rings on this device for the person who is leaving. The page registers it again for the next person.
 * If the server cannot be told, the address itself is given up, so a ring to it goes nowhere.
 */
export async function forget(): Promise<void> {
  const worker = await navigator.serviceWorker?.getRegistration();
  const subscription = await worker?.pushManager?.getSubscription();
  if (!worker || !subscription) return;
  for (const shown of await worker.getNotifications()) shown.close();
  const { endpoint } = subscription;
  await request<void>("DELETE", "/devices", { endpoint }, { staysHere: true, limitMs: LEAVE_MS }).catch(() => subscription.unsubscribe());
}
